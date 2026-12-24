using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using FluentAssertions;
using Microsoft.Extensions.DependencyInjection;
using NSubstitute;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Marketplace.Application;
using Xunit;

namespace ProMarket.UnitTests.Api;

/// <summary>
/// docs/52 sections 4 and 5 at the API: only the owner (`marketplace.page.edit`) reaches the business routes, the
/// trades and cities need no sign-in and are cacheable, and the tenant is the route's organization, never the body's.
/// </summary>
[Collection(ApiHostGroup.Name)]
public sealed class MarketplaceEndpointTests : IDisposable
{
    private static readonly Guid AccountId = Guid.CreateVersion7();
    private static readonly Guid BusinessId = Guid.CreateVersion7();

    private readonly IMarketplaceService service = Substitute.For<IMarketplaceService>();
    private readonly IMarketplaceReferenceData reference = Substitute.For<IMarketplaceReferenceData>();
    private readonly TestApi api;

    public MarketplaceEndpointTests()
    {
        api = new TestApi(configure: services =>
        {
            services.AddSingleton(service);
            services.AddSingleton(reference);
        });
        api.Accounts.FindByExternalIdentityAsync(TestApi.CustomerIssuer, "user-123", Arg.Any<CancellationToken>())
            .Returns(new AccountSnapshot(AccountId, AccountStatus.Active, EmailVerified: true));
    }

    public void Dispose() => api.Dispose();

    public static TheoryData<string, string> EveryBusinessRoute => new()
    {
        { "GET", "business/page" },
        { "PUT", "business/page" },
        { "PUT", "business/trades" },
        { "PUT", "business/cities" },
    };

    [Theory]
    [MemberData(nameof(EveryBusinessRoute))]
    public async Task AnyoneButTheOwner_Gets403OnEveryBusinessRoute(string method, string path)
    {
        foreach (var role in new[] { SystemRoles.Admin, SystemRoles.Staff, SystemRoles.Client })
        {
            GivenMembership(role);

            var response = await SendAsync(method, path, api.CustomerToken());

            response.StatusCode.Should().Be(HttpStatusCode.Forbidden, $"{role.Key} may not {method} {path}");
        }

        service.ReceivedCalls().Should().BeEmpty();
    }

    [Theory]
    [MemberData(nameof(EveryBusinessRoute))]
    public async Task WithoutSignIn_EveryBusinessRouteIs401(string method, string path)
    {
        var response = await SendAsync(method, path, token: null);

        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        service.ReceivedCalls().Should().BeEmpty();
    }

    [Fact]
    public async Task TheOwner_SetsTrades_ForTheRoutesBusiness()
    {
        GivenMembership(SystemRoles.Owner);
        var trade = Guid.CreateVersion7();
        service.SetTradesAsync(Arg.Any<TenantContext>(), Arg.Any<IReadOnlyList<Guid>?>(), Arg.Any<CancellationToken>()).Returns(Page());

        var response = await SendAsync("PUT", "business/trades", api.CustomerToken(), new { tradeIds = new[] { trade }, organizationId = Guid.CreateVersion7() });

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        await service.Received(1).SetTradesAsync(
            Arg.Is<TenantContext>(t => t.OrganizationId == BusinessId && t.UserAccountId == AccountId),
            Arg.Is<IReadOnlyList<Guid>?>(ids => ids!.Count == 1 && ids[0] == trade),
            Arg.Any<CancellationToken>());
        (await response.Content.ReadAsStringAsync()).Should().Contain("\"listing\":{\"listed\":false,\"missing\":[\"verification\"]}").And.Contain("\"version\":\"3\"");
    }

    [Theory]
    [InlineData("/api/v1/public/trades")]
    [InlineData("/api/v1/public/cities")]
    public async Task TradesAndCities_NeedNoSignIn_AndAreCachedAnHour(string path)
    {
        reference.TradesAsync(Arg.Any<CancellationToken>()).Returns([new TradeView(Guid.CreateVersion7(), "mizug-avir", "מיזוג אוויר", false)]);
        reference.CitiesAsync(Arg.Any<CancellationToken>()).Returns([new CityView(Guid.CreateVersion7(), "raanana", "רעננה", "sharon")]);

        var response = await api.CreateClient().GetAsync(path);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        response.Headers.CacheControl!.ToString().Should().Be("public, max-age=3600");
        (await response.Content.ReadAsStringAsync()).Should().Contain("\"slug\":");
    }

    private static BusinessPageView Page() =>
        new("mizug-hasharon", "מיזוג השרון", null, null, "pending", false, ["verification"], [], [], [], 0, 3);

    private async Task<HttpResponseMessage> SendAsync(string method, string path, string? token, object? body = null)
    {
        using var request = new HttpRequestMessage(new HttpMethod(method), $"/api/v1/organizations/{BusinessId}/{path}");
        if (method == "PUT")
        {
            request.Content = JsonContent.Create(body ?? new { });
        }

        if (token is not null)
        {
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }

        return await api.CreateClient().SendAsync(request);
    }

    private void GivenMembership(SystemRole role) =>
        api.Memberships.FindAsync(AccountId, BusinessId, Arg.Any<CancellationToken>())
            .Returns(new MembershipSnapshot(Guid.CreateVersion7(), role.Role, MembershipStatus.Active, OrganizationStatus.Active, role.Permissions));
}
