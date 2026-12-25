using System.Net;
using System.Net.Http.Json;
using System.Reflection;
using System.Text.RegularExpressions;
using FluentAssertions;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using NSubstitute;
using ProMarket.Api.Abuse;
using ProMarket.Api.Identity.PhoneSignIn;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.RateLimits;
using ProMarket.Platform.Modules.Identity.PhoneSignIn;
using ProMarket.UnitTests.Api;
using Xunit;

namespace ProMarket.UnitTests.Abuse;

/// <summary>OPS-1: the pumping guard of phone sign-in, Turnstile, and the rule that a bulk public answer holds no phone.</summary>
public sealed partial class AbuseGuardTests
{
    // ---- SMS pumping guard -------------------------------------------------------------------------------------

    private sealed class FakeCounter : IDailyCounter
    {
        private readonly Dictionary<string, int> counts = [];

        public Task<int> HitAsync(string bucket, string client, CancellationToken cancellationToken)
        {
            var key = $"{bucket}|{client}";
            counts[key] = counts.GetValueOrDefault(key) + 1;
            return Task.FromResult(counts[key]);
        }
    }

    private sealed class Rig
    {
        public IPhoneSignInService Inner { get; } = Substitute.For<IPhoneSignInService>();

        public FakeCounter Counter { get; } = new();

        public SmsPumpingGuard Guard(PhoneSignInSettings settings) =>
            new(Inner, Counter, settings, new FixedClock(new DateTimeOffset(2026, 12, 25, 18, 0, 0, TimeSpan.Zero)), Serilog.Core.Logger.None);

        public static Task<PhoneChallengeView> Start(SmsPumpingGuard guard, string phone = "050-2345678", string? address = "203.0.113.5") =>
            guard.StartAsync(phone, address, null, "c", CancellationToken.None);
    }

    private sealed class FixedClock(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }

    private static PhoneSignInSettings Settings(int perPhone = 3, int perIp = 4, int budget = 5, bool disabled = false) =>
        PhoneSignInSettings.Defaults with { SendsPerPhonePerDay = perPhone, SendsPerIpPerDay = perIp, DailySendBudget = budget, SendsDisabled = disabled };

    [Theory]
    [InlineData("+12025550143")]
    [InlineData("+447700900123")]
    [InlineData("03-1234567")]
    [InlineData("1-900-555-0100")]
    public async Task OnlyIsraeliMobileNumbers_AreEverSentTo(string phone)
    {
        var rig = new Rig();
        var act = () => Rig.Start(rig.Guard(Settings()), phone);

        (await act.Should().ThrowAsync<DomainRuleViolationException>()).Which.Code.Should().Be("phone.invalid");
        await rig.Inner.DidNotReceiveWithAnyArgs().StartAsync(default, default, default, default!, default);
    }

    [Fact]
    public async Task APhone_GetsAtMostItsDailyCap_AndTheRefusalWaitsUntilMidnightUtc()
    {
        var rig = new Rig();
        var guard = rig.Guard(Settings(perPhone: 3, perIp: 100, budget: 100));

        for (var i = 0; i < 3; i++)
        {
            await Rig.Start(guard, address: $"203.0.113.{i}");
        }

        var act = () => Rig.Start(guard, address: "203.0.113.200");
        var refused = (await act.Should().ThrowAsync<DomainRuleViolationException>()).Which;
        refused.Kind.Should().Be(ViolationKind.TooManyRequests);
        refused.Code.Should().Be("rate_limited");
        refused.RetryAfter.Should().Be(TimeSpan.FromHours(6));
        await rig.Inner.ReceivedWithAnyArgs(3).StartAsync(default, default, default, default!, default);
    }

    [Fact]
    public async Task AnAddress_GetsAtMostItsDailyCap_AcrossManyNumbers()
    {
        var rig = new Rig();
        var guard = rig.Guard(Settings(perPhone: 100, perIp: 4, budget: 100));

        for (var i = 0; i < 4; i++)
        {
            await Rig.Start(guard, $"050-234567{i}");
        }

        var act = () => Rig.Start(guard, "050-2345679");
        (await act.Should().ThrowAsync<DomainRuleViolationException>()).Which.Code.Should().Be("rate_limited");
    }

    [Fact]
    public async Task TheDaysSendBudget_IsAKillSwitch_AndOneAddressCannotSpendItAlone()
    {
        var rig = new Rig();
        var guard = rig.Guard(Settings(perPhone: 100, perIp: 3, budget: 5));

        // One attacker address is stopped by its own cap and uses 3 of the 5.
        for (var i = 0; i < 3; i++)
        {
            await Rig.Start(guard, $"050-234567{i}", "198.51.100.1");
        }

        var capped = () => Rig.Start(guard, "050-2345679", "198.51.100.1");
        (await capped.Should().ThrowAsync<DomainRuleViolationException>()).Which.Code.Should().Be("rate_limited");

        // Others still get the last two; then everyone is refused with 503 until midnight.
        await Rig.Start(guard, "052-7654321", "198.51.100.2");
        await Rig.Start(guard, "052-7654322", "198.51.100.3");
        var exhausted = () => Rig.Start(guard, "052-7654323", "198.51.100.4");
        var refused = (await exhausted.Should().ThrowAsync<DomainRuleViolationException>()).Which;
        refused.Kind.Should().Be(ViolationKind.ServiceUnavailable);
        refused.Code.Should().Be("phone_sign_in.budget_exhausted");
        await rig.Inner.ReceivedWithAnyArgs(5).StartAsync(default, default, default, default!, default);
    }

    [Fact]
    public async Task TheManualSwitch_RefusesEverySend_AndCheckingACodeIsNotASend()
    {
        var rig = new Rig();
        var guard = rig.Guard(Settings(disabled: true));

        var act = () => Rig.Start(guard);
        (await act.Should().ThrowAsync<DomainRuleViolationException>()).Which.Code.Should().Be("phone_sign_in.unavailable");

        await guard.VerifyAsync(Guid.NewGuid(), "123456", null, null, "c", CancellationToken.None);
        await rig.Inner.Received(1).VerifyAsync(Arg.Any<Guid>(), "123456", null, null, "c", Arg.Any<CancellationToken>());
    }

    [Fact]
    public void TheDefaults_AreFiniteAndOrdered()
    {
        var d = PhoneSignInSettings.Defaults;
        d.SendsPerPhonePerDay.Should().BeGreaterThan(d.SendsPerPhonePerHour);
        d.SendsPerIpPerDay.Should().BeGreaterThan(d.SendsPerIpPerHour);
        d.DailySendBudget.Should().BeGreaterThan(d.SendsPerIpPerDay);
        d.SendsDisabled.Should().BeFalse();

        var read = PhoneSignInSettings.From(name => name switch
        {
            "PhoneSignIn:DailySendBudget" => "50",
            "PhoneSignIn:SendsDisabled" => "true",
            "PhoneSignIn:SendsPerPhonePerDay" => "-3",
            _ => null
        });
        read.DailySendBudget.Should().Be(50);
        read.SendsDisabled.Should().BeTrue();
        read.SendsPerPhonePerDay.Should().Be(d.SendsPerPhonePerDay);
    }

    // ---- Turnstile ---------------------------------------------------------------------------------------------

    private sealed class SiteVerifyStub(HttpStatusCode status, string body) : HttpMessageHandler
    {
        public List<string> Forms { get; } = [];

        public int Calls { get; private set; }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Calls++;
            request.RequestUri.Should().Be(new Uri(TurnstileVerifier.SiteVerifyUrl));
            Forms.Add(await request.Content!.ReadAsStringAsync(cancellationToken));
            return new HttpResponseMessage(status) { Content = new StringContent(body, System.Text.Encoding.UTF8, "application/json") };
        }
    }

    private static TurnstileVerifier Verifier(SiteVerifyStub stub, TurnstileSettings? settings = null) =>
        new(new HttpClient(stub), settings ?? new TurnstileSettings("secret-key", null, false), Serilog.Core.Logger.None);

    [Fact]
    public async Task AValidToken_PassesAndSiteverifyGetsTheSecretTheTokenAndTheAddress()
    {
        var stub = new SiteVerifyStub(HttpStatusCode.OK, """{"success":true}""");
        await Verifier(stub).VerifyAsync("token-1", "203.0.113.5", CancellationToken.None);

        stub.Forms.Should().ContainSingle().Which.Should().Contain("secret=secret-key").And.Contain("response=token-1").And.Contain("remoteip=203.0.113.5");
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public async Task AMissingToken_Is400CaptchaRequired_WithoutCallingCloudflare(string? token)
    {
        var stub = new SiteVerifyStub(HttpStatusCode.OK, """{"success":true}""");
        var act = () => Verifier(stub).VerifyAsync(token, null, CancellationToken.None);

        var refused = (await act.Should().ThrowAsync<DomainRuleViolationException>()).Which;
        refused.Kind.Should().Be(ViolationKind.Validation);
        refused.Code.Should().Be("captcha.required");
        stub.Calls.Should().Be(0);
    }

    [Fact]
    public async Task ARejectedToken_AndAnOversizedOne_Are400CaptchaFailed()
    {
        var rejecting = new SiteVerifyStub(HttpStatusCode.OK, """{"success":false,"error-codes":["timeout-or-duplicate"]}""");
        var act = () => Verifier(rejecting).VerifyAsync("old", null, CancellationToken.None);
        (await act.Should().ThrowAsync<DomainRuleViolationException>()).Which.Code.Should().Be("captcha.failed");

        var huge = () => Verifier(rejecting).VerifyAsync(new string('x', 5000), null, CancellationToken.None);
        (await huge.Should().ThrowAsync<DomainRuleViolationException>()).Which.Code.Should().Be("captcha.failed");
        rejecting.Calls.Should().Be(1);
    }

    [Fact]
    public async Task WhenCloudflareFailsOrNoSecretIsSet_TheCheckFailsClosedWith503()
    {
        var down = new SiteVerifyStub(HttpStatusCode.BadGateway, "bad gateway");
        var act = () => Verifier(down).VerifyAsync("token", null, CancellationToken.None);
        var refused = (await act.Should().ThrowAsync<DomainRuleViolationException>()).Which;
        (refused.Kind, refused.Code).Should().Be((ViolationKind.ServiceUnavailable, "captcha.unavailable"));

        var noSecret = () => Verifier(new SiteVerifyStub(HttpStatusCode.OK, """{"success":true}"""), new TurnstileSettings(null, null, false))
            .VerifyAsync("token", null, CancellationToken.None);
        (await noSecret.Should().ThrowAsync<DomainRuleViolationException>()).Which.Code.Should().Be("captcha.unavailable");
    }

    [Theory]
    [InlineData(null, null, null, true)]
    [InlineData("local", null, null, true)]
    [InlineData("dev", null, null, false)]
    [InlineData("prod", null, null, false)]
    [InlineData("local", "promarket-dev-api", null, false)]
    [InlineData(null, null, "/promarket/dev/turnstile/secret", false)]
    public void TheLocalBypass_ExistsOnlyWhenNotDeployedAndNoSecretIsConfigured(string? environment, string? lambdaName, string? parameter, bool bypass)
    {
        var configuration = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["PROMARKET_ENVIRONMENT"] = environment,
            ["AWS_LAMBDA_FUNCTION_NAME"] = lambdaName,
            ["TURNSTILE_SECRET_PARAMETER"] = parameter
        }).Build();

        TurnstileSettings.From(configuration).LocalBypass.Should().Be(bypass);
    }

    [Fact]
    public void NoSettingCanSwitchTheBypassOnInADeployedEnvironment()
    {
        var configuration = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["PROMARKET_ENVIRONMENT"] = "prod",
            ["TURNSTILE_LOCAL_BYPASS"] = "true",
            ["Turnstile:Bypass"] = "true",
            ["TURNSTILE_ENABLED"] = "false"
        }).Build();

        TurnstileSettings.From(configuration).LocalBypass.Should().BeFalse();
    }

    [Fact]
    public async Task TheFiveAbuseProneRoutes_RefuseARequestWithoutAValidTurnstileToken()
    {
        var verifier = Substitute.For<ITurnstileVerifier>();
        verifier.VerifyAsync(Arg.Any<string?>(), Arg.Any<string?>(), Arg.Any<CancellationToken>())
            .Returns(_ => throw new DomainRuleViolationException(ViolationKind.Validation, "captcha.required", "Confirm that you are a person."));

        using var api = new TestApi(configure: services => services.AddSingleton(verifier));
        using var client = api.CreateClient();
        client.DefaultRequestHeaders.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", api.CustomerToken());

        foreach (var path in new[]
        {
            "/api/v1/auth/phone/start",
            "/api/v1/me/phone",
            "/api/v1/me/inquiries",
            "/api/v1/reviews",
            "/api/v1/organizations"
        })
        {
            var response = await client.PostAsJsonAsync(path, new { });
            response.StatusCode.Should().Be(HttpStatusCode.BadRequest, path);
            (await response.Content.ReadAsStringAsync()).Should().Contain("captcha.required", path);
        }
    }

    // ---- No phone numbers in bulk public answers ----------------------------------------------------------------

    [GeneratedRegex("phone|mobile|whatsapp|e-?mail|msisdn|telephone", RegexOptions.IgnoreCase)]
    private static partial Regex ContactProperty();

    [Fact]
    public void PublicDirectoryAndBusinessAnswers_HoldNoPhoneOrEmailProperty()
    {
        var contracts = typeof(ProMarket.Contracts.Api.Marketplace.PublicBusinessResponse).Assembly;
        var platform = typeof(ProMarket.Platform.Modules.Marketplace.Application.PublicBusinessView).Assembly;
        var types = contracts.GetTypes().Concat(platform.GetTypes())
            .Where(t => t.IsPublic && t.Namespace is { } ns && ns.Contains("Marketplace", StringComparison.Ordinal))
            .Where(t => t.Name.StartsWith("PublicBusiness", StringComparison.Ordinal)
                        || t.Name.StartsWith("PublicPicture", StringComparison.Ordinal)
                        || t.Name.StartsWith("Directory", StringComparison.Ordinal)
                        || t.Name.StartsWith("PublicReview", StringComparison.Ordinal))
            .ToList();

        types.Should().NotBeEmpty();
        var offenders = types
            .SelectMany(t => t.GetProperties(BindingFlags.Public | BindingFlags.Instance), (t, p) => (Type: t.Name, Property: p.Name))
            .Where(x => ContactProperty().IsMatch(x.Property))
            .Select(x => $"{x.Type}.{x.Property}")
            .ToList();

        offenders.Should().BeEmpty("a professional's phone is never in a list or a public page; contact goes through an inquiry (rule R-6)");
    }
}
