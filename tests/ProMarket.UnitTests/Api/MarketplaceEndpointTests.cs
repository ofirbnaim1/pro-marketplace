using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using FluentAssertions;
using Microsoft.Extensions.DependencyInjection;
using NSubstitute;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Marketplace.Application;
using ProMarket.Platform.Modules.Marketplace.Domain;
using ProMarket.Platform.Modules.Media;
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
    private readonly IPublicBusinessPages pages = Substitute.For<IPublicBusinessPages>();
    private readonly IPublicDirectory directory = Substitute.For<IPublicDirectory>();
    private readonly IMediaStore media = Substitute.For<IMediaStore>();
    private readonly TestApi api;

    public MarketplaceEndpointTests()
    {
        api = new TestApi(configure: services =>
        {
            services.AddSingleton(service);
            services.AddSingleton(reference);
            services.AddSingleton(pages);
            services.AddSingleton(directory);
            services.AddSingleton(media);
        });
        media.Available.Returns(true);
        media.PresignGet(Arg.Any<string>(), Arg.Any<TimeSpan>()).Returns(call => new Uri($"https://media.test/{call.ArgAt<string>(0)}?signed"));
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
        { "PUT", "business/publication" },
        { "GET", "business/contact" },
        { "PUT", "business/contact" },
        { "GET", "business/hours" },
        { "PUT", "business/hours" },
        { "GET", "business/pictures" },
        { "PUT", "business/pictures" },
        { "DELETE", $"business/pictures/{Guid.CreateVersion7()}" },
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

    [Fact]
    public async Task APublishedBusinessPage_NeedsNoSignIn_IsCachedFiveMinutes_AndCarriesPublicFieldsOnly()
    {
        var picture = Guid.CreateVersion7();
        pages.FindAsync("mizug-hasharon", Arg.Any<CancellationToken>()).Returns(new PublicBusinessView(
            BusinessId,
            "mizug-hasharon",
            "מיזוג השרון",
            "מתקינים מזגנים",
            12,
            true,
            [new TradeView(Guid.CreateVersion7(), "mizug-avir", "מיזוג אוויר", false)],
            [new CityView(Guid.CreateVersion7(), "raanana", "רעננה", "sharon")],
            [new PriceLineView(Guid.CreateVersion7(), "ביקור טכנאי", 250, null)],
            [new PublicPictureView(picture, "מזגן בסלון")],
            new RatingView(3, 4.5m, 5m, 4m, 4.5m, 4.5m)));

        var response = await api.CreateClient().GetAsync("/api/v1/public/businesses/mizug-hasharon");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        response.Headers.CacheControl!.ToString().Should().Be("public, max-age=300");
        var body = await response.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
        body.EnumerateObject().Select(p => p.Name).Should().BeEquivalentTo(
            "slug", "displayName", "about", "yearsInBusiness", "verified", "trades", "cities", "priceLines", "pictures", "rating", "responseMinutes", "phone", "emergency", "hours", "licences");
        body.GetProperty("phone").ValueKind.Should().Be(System.Text.Json.JsonValueKind.Null, "the phone appears only when its owner switched it on");
        body.GetProperty("rating").GetProperty("count").GetInt32().Should().Be(3);
        body.GetProperty("rating").GetProperty("overall").GetDecimal().Should().Be(4.5m);
        var pictures = body.GetProperty("pictures").EnumerateArray().ToList();
        pictures.Should().ContainSingle();
        pictures[0].EnumerateObject().Select(p => p.Name).Should().BeEquivalentTo("url", "caption");
        pictures[0].GetProperty("url").GetString().Should().StartWith("https://media.test/").And.Contain(picture.ToString());
        pictures[0].GetProperty("caption").GetString().Should().Be("מזגן בסלון");
    }

    [Fact]
    public async Task AnUnknownOrUnpublishedBusiness_Is404_WithOneCode()
    {
        pages.FindAsync(Arg.Any<string>(), Arg.Any<CancellationToken>()).Returns((PublicBusinessView?)null);

        var response = await api.CreateClient().GetAsync("/api/v1/public/businesses/no-such-business");

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await response.Content.ReadAsStringAsync()).Should().Contain("\"code\":\"business.not_found\"");
    }

    [Fact]
    public async Task TheDirectory_NeedsNoSignIn_IsCachedAMinute_PassesTheQuery_AndCarriesPublicFieldsOnly()
    {
        var cover = Guid.CreateVersion7();
        var trade = new TradeView(Guid.CreateVersion7(), "mizug-avir", "מיזוג אוויר", false);
        var city = new CityView(Guid.CreateVersion7(), "raanana", "רעננה", "sharon");
        directory.SearchAsync(Arg.Any<DirectoryQuery>(), Arg.Any<CancellationToken>()).Returns(new DirectoryPageView(
            trade,
            city,
            [new DirectoryEntryView(BusinessId, "mizug-hasharon", "מיזוג השרון", "מתקינים מזגנים", cover, null, 0, 12, true, 250, null, [trade], [city])],
            "next"));

        var response = await api.CreateClient().GetAsync("/api/v1/public/directory?trade=mizug-avir&city=raanana&q=abc&limit=5&cursor=c1");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        response.Headers.CacheControl!.ToString().Should().Be("public, max-age=60");
        await directory.Received(1).SearchAsync(new DirectoryQuery("mizug-avir", "raanana", "abc", null, "c1", 5), Arg.Any<CancellationToken>());
        var text = await response.Content.ReadAsStringAsync();
        var body = System.Text.Json.JsonSerializer.Deserialize<System.Text.Json.JsonElement>(text);
        body.GetProperty("nextCursor").GetString().Should().Be("next");
        var entry = body.GetProperty("items")[0];
        entry.EnumerateObject().Select(p => p.Name).Should().BeEquivalentTo(
            "slug", "displayName", "summary", "coverUrl", "ratingAverage", "ratingCount", "yearsInBusiness", "verified", "priceFromIls", "responseMinutes", "trades", "cities", "emergency", "openNow", "licenceLabel");
        var coverUrl = entry.GetProperty("coverUrl").GetString()!;
        coverUrl.Should().StartWith("https://media.test/").And.Contain(cover.ToString());
        text.Replace(coverUrl.Replace("&", "\\u0026", StringComparison.Ordinal), string.Empty, StringComparison.Ordinal).Replace(coverUrl, string.Empty, StringComparison.Ordinal)
            .Should().NotContain(BusinessId.ToString(), "the organization's id is only inside the signed picture URL");
    }

    [Fact]
    public async Task TheDirectoryWithoutALimit_AsksForTwenty()
    {
        directory.SearchAsync(Arg.Any<DirectoryQuery>(), Arg.Any<CancellationToken>()).Returns(new DirectoryPageView(null, null, [], null));

        var response = await api.CreateClient().GetAsync("/api/v1/public/directory");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        await directory.Received(1).SearchAsync(new DirectoryQuery(null, null, null, null, null, 20), Arg.Any<CancellationToken>());
        (await response.Content.ReadAsStringAsync()).Should().Contain("\"items\":[]").And.Contain("\"nextCursor\":null");
    }

    [Fact]
    public async Task TheOwner_TakesThePageOffline_AndTheResponseSaysSo()
    {
        GivenMembership(SystemRoles.Owner);
        service.SetPublishedAsync(Arg.Any<TenantContext>(), false, Arg.Any<CancellationToken>())
            .Returns(Page() with { Published = false, ListingMissing = ["verification", "published"] });

        var response = await SendAsync("PUT", "business/publication", api.CustomerToken(), new { published = false });

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        await service.Received(1).SetPublishedAsync(Arg.Is<TenantContext>(t => t.OrganizationId == BusinessId), false, Arg.Any<CancellationToken>());
        (await response.Content.ReadAsStringAsync()).Should().Contain("\"published\":false").And.Contain("\"missing\":[\"verification\",\"published\"]");
    }

    [Fact]
    public async Task PublicationWithoutAValue_Is400()
    {
        GivenMembership(SystemRoles.Owner);

        var response = await SendAsync("PUT", "business/publication", api.CustomerToken(), new { });

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync()).Should().Contain("published.required");
        service.ReceivedCalls().Should().BeEmpty();
    }

    [Fact]
    public async Task ThePicturesOfWork_ComeWithSignedUrls_AndTheLimit()
    {
        GivenMembership(SystemRoles.Owner);
        var picture = Guid.CreateVersion7();
        service.ListPicturesAsync(Arg.Any<TenantContext>(), Arg.Any<CancellationToken>())
            .Returns([new BusinessPictureView(picture, "מזגן בסלון", 1600, 1200)]);

        var response = await SendAsync("GET", "business/pictures", api.CustomerToken());

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var body = await response.Content.ReadAsStringAsync();
        body.Should().Contain($"\"mediaId\":\"{picture}\"").And.Contain("\"caption\":\"מזגן בסלון\"").And.Contain("\"maxPictures\":12");
        body.Should().Contain($"https://media.test/media/{BusinessId}/{picture}/large.webp?signed").And.Contain("small.webp");
    }

    [Fact]
    public async Task TheOwner_ArrangesAndRemovesPictures()
    {
        GivenMembership(SystemRoles.Owner);
        var (a, b) = (Guid.CreateVersion7(), Guid.CreateVersion7());
        service.ArrangePicturesAsync(Arg.Any<TenantContext>(), Arg.Any<IReadOnlyList<PictureInput?>?>(), Arg.Any<CancellationToken>()).Returns([]);

        var arranged = await SendAsync("PUT", "business/pictures", api.CustomerToken(), new { pictures = new object[] { new { mediaId = b, caption = "אחרי" }, new { mediaId = a } } });
        var removed = await SendAsync("DELETE", $"business/pictures/{a}", api.CustomerToken());

        arranged.StatusCode.Should().Be(HttpStatusCode.OK);
        await service.Received(1).ArrangePicturesAsync(
            Arg.Any<TenantContext>(),
            Arg.Is<IReadOnlyList<PictureInput?>?>(p => p!.Count == 2 && p[0]!.MediaId == b && p[0]!.Caption == "אחרי" && p[1]!.MediaId == a && p[1]!.Caption == null),
            Arg.Any<CancellationToken>());
        removed.StatusCode.Should().Be(HttpStatusCode.NoContent);
        await service.Received(1).RemovePictureAsync(Arg.Is<TenantContext>(t => t.OrganizationId == BusinessId), a, Arg.Any<CancellationToken>());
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
