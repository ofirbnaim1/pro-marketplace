using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using FluentAssertions;
using Microsoft.Extensions.Configuration;
using NSubstitute;
using ProMarket.Api.Tenancy;
using ProMarket.Contracts.Api.Platform;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.PlatformAdmin;
using Xunit;

namespace ProMarket.UnitTests.Api;

/// <summary>
/// The operator second factor and access log at the route (SEC-3): no console route answers before this sign-in passed
/// the authenticator code, a change needs a code from the last ten minutes, and every call is logged by route name and
/// record id only.
/// </summary>
[Collection(ApiHostGroup.Name)]
public sealed class OperatorMfaGateTests : IDisposable
{
    private static readonly Guid OperatorId = Guid.CreateVersion7();
    private static readonly Guid StudioId = Guid.CreateVersion7();
    private static readonly long AuthTime = DateTimeOffset.UtcNow.AddMinutes(-3).ToUnixTimeSeconds();

    private readonly TestApi api = new();

    public OperatorMfaGateTests()
    {
        api.Operators.FindActiveAsync(TestApi.OperatorIssuer, "operator-1", Arg.Any<CancellationToken>()).Returns((OperatorId, "kris@example.com"));
        api.Platform.GetAsync(Arg.Any<OperatorContext>(), StudioId, Arg.Any<CancellationToken>()).Returns(
            new PlatformOrganizationView(StudioId, "x", "X", OrganizationStatus.Active, DateTimeOffset.UtcNow, Guid.CreateVersion7(), "o@example.com", null, new MemberCounts(1, 0, 0, 0)));
    }

    public void Dispose() => api.Dispose();

    private void State(bool enrolled, bool verified, bool stepUp) =>
        api.OperatorMfa.StateAsync(OperatorId, AuthTime, Arg.Any<CancellationToken>()).Returns(new OperatorMfaState(enrolled, verified, stepUp, 10));

    private string Token() => api.Token(TestApi.OperatorIssuer, TestApi.OperatorClient, "operator-1", extraClaims: new Claim("auth_time", AuthTime.ToString(System.Globalization.CultureInfo.InvariantCulture)));

    private async Task<HttpResponseMessage> SendAsync(HttpMethod method, string path, object? body = null)
    {
        using var request = new HttpRequestMessage(method, path);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", Token());
        if (body is not null)
        {
            request.Content = JsonContent.Create(body);
        }

        return await api.CreateClient().SendAsync(request);
    }

    private static async Task<string?> CodeOf(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("code").GetString();

    [Fact]
    public async Task WithoutAnAuthenticatorApp_EveryConsoleRouteIs403_MfaEnrollmentRequired()
    {
        State(enrolled: false, verified: false, stepUp: false);

        var response = await SendAsync(HttpMethod.Get, $"/api/v1/platform/organizations/{StudioId}");

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await CodeOf(response)).Should().Be("operator.mfa_enrollment_required");
        await api.Platform.DidNotReceive().GetAsync(Arg.Any<OperatorContext>(), Arg.Any<Guid>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task AnEnrolledOperatorWhoHasNotEnteredACode_IsRefused_MfaRequired()
    {
        State(enrolled: true, verified: false, stepUp: false);

        var response = await SendAsync(HttpMethod.Get, $"/api/v1/platform/organizations/{StudioId}");

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await CodeOf(response)).Should().Be("operator.mfa_required");
    }

    [Fact]
    public async Task AReadAfterTheCode_Works_WithoutAStepUp()
    {
        State(enrolled: true, verified: true, stepUp: false);

        (await SendAsync(HttpMethod.Get, $"/api/v1/platform/organizations/{StudioId}")).StatusCode.Should().Be(HttpStatusCode.OK);
    }

    [Theory]
    [InlineData("POST", "suspend")]
    [InlineData("POST", "reactivate")]
    public async Task AChange_NeedsACodeFromTheLastTenMinutes(string method, string action)
    {
        State(enrolled: true, verified: true, stepUp: false);

        var response = await SendAsync(new HttpMethod(method), $"/api/v1/platform/organizations/{StudioId}/{action}", new ReasonRequest("a good reason"));

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await CodeOf(response)).Should().Be("operator.mfa_step_up_required");
        await api.Platform.DidNotReceive().SetStatusAsync(Arg.Any<OperatorContext>(), Arg.Any<Guid>(), Arg.Any<OrganizationStatus>(), Arg.Any<string>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task AChange_WithAFreshCode_Works()
    {
        State(enrolled: true, verified: true, stepUp: true);
        api.Platform.SetStatusAsync(Arg.Any<OperatorContext>(), StudioId, OrganizationStatus.Suspended, "a good reason", Arg.Any<CancellationToken>())
            .Returns(new PlatformOrganizationView(StudioId, "x", "X", OrganizationStatus.Suspended, DateTimeOffset.UtcNow, Guid.CreateVersion7(), "o@example.com", null, new MemberCounts(1, 0, 0, 0)));

        (await SendAsync(HttpMethod.Post, $"/api/v1/platform/organizations/{StudioId}/suspend", new ReasonRequest("a good reason"))).StatusCode.Should().Be(HttpStatusCode.OK);
    }

    [Fact]
    public async Task TheMfaRoutes_AnswerBeforeTheCodeIsEntered()
    {
        State(enrolled: false, verified: false, stepUp: false);

        var response = await SendAsync(HttpMethod.Get, "/api/v1/platform/mfa");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var status = await response.Content.ReadFromJsonAsync<OperatorMfaStatusResponse>();
        status!.Required.Should().BeTrue();
        status.Enrolled.Should().BeFalse();
    }

    [Fact]
    public async Task TheAccessLog_NeedsAFreshCode_BecauseItNamesWhoLookedAtWhat()
    {
        State(enrolled: true, verified: true, stepUp: false);

        var response = await SendAsync(HttpMethod.Get, "/api/v1/platform/access-log");

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await CodeOf(response)).Should().Be("operator.mfa_step_up_required");
    }

    [Fact]
    public async Task EveryCall_IsLogged_ByRouteNameAndRecordId_AlsoWhenRefused()
    {
        State(enrolled: true, verified: true, stepUp: false);
        await SendAsync(HttpMethod.Get, $"/api/v1/platform/organizations/{StudioId}?secret=not-logged");
        await SendAsync(HttpMethod.Post, $"/api/v1/platform/organizations/{StudioId}/suspend", new ReasonRequest("private reason text"));

        var calls = api.OperatorAccessLog.ReceivedCalls().Select(c => (OperatorAccessEntry)c.GetArguments()[1]!).ToList();
        calls.Should().HaveCount(2);
        calls[0].Should().Be(new OperatorAccessEntry("platformGetOrganization", "GET", "/api/v1/platform/organizations/{organizationId:guid}", "organization", StudioId, "allowed"));
        calls[1].Action.Should().Be("platformSuspendOrganization");
        calls[1].Outcome.Should().Be("step_up_required");
        calls.Should().OnlyContain(c => !c.Route.Contains("secret", StringComparison.Ordinal) && !c.Route.Contains("private", StringComparison.Ordinal));
    }

    [Fact]
    public async Task AFailedLogWrite_StopsTheCall()
    {
        State(enrolled: true, verified: true, stepUp: true);
        api.OperatorAccessLog.WriteAsync(Arg.Any<OperatorContext>(), Arg.Any<OperatorAccessEntry>(), Arg.Any<CancellationToken>()).Returns(Task.FromException(new InvalidOperationException("log down")));

        (await SendAsync(HttpMethod.Get, $"/api/v1/platform/organizations/{StudioId}")).StatusCode.Should().Be(HttpStatusCode.InternalServerError);
        await api.Platform.DidNotReceive().GetAsync(Arg.Any<OperatorContext>(), Arg.Any<Guid>(), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData("off", "local", true, false)]
    [InlineData("off", "dev", false, true)]
    [InlineData("off", "production", false, true)]
    [InlineData("OFF", null, false, true)]
    [InlineData(null, "local", true, true)]
    [InlineData("on", "local", true, true)]
    public void TheFactor_CanBeSwitchedOff_OnlyInALocalRun(string? setting, string? environment, bool _, bool required)
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["PROMARKET_OPERATOR_MFA"] = setting, ["PROMARKET_ENVIRONMENT"] = environment })
            .Build();

        OperatorMfaPolicy.From(configuration).Required.Should().Be(required);
    }
}
