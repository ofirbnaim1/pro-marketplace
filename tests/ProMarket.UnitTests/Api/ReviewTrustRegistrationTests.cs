using FluentAssertions;
using Microsoft.Extensions.Configuration;
using ProMarket.Api.DependencyInjection;
using ProMarket.Api.Identity.PhoneSignIn;
using ProMarket.Platform.Modules.Identity.PhoneSignIn;
using ProMarket.Platform.Modules.Marketplace.Application;
using Xunit;

namespace ProMarket.UnitTests.Api;

/// <summary>
/// Rule R-4 (SEC-1 F-4, decided 2026-12-25) and the phone-hash pepper (SEC-1 F-7): where phone sign-in works, a review
/// link sent to a phone needs the account's verified phone; the development pepper never reaches a deployed process.
/// </summary>
public sealed class ReviewTrustRegistrationTests
{
    private static IConfiguration Config(params (string Key, string Value)[] values) =>
        new ConfigurationBuilder().AddInMemoryCollection(values.Select(v => new KeyValuePair<string, string?>(v.Key, v.Value))).Build();

    [Fact]
    public void WherePhoneSignInWorks_OnlyAVerifiedPhoneCounts()
    {
        using var issuer = new LocalPhoneSessionIssuer("none", TimeProvider.System);
        var sender = new LocalCodeSender(Serilog.Core.Logger.None);

        ReviewTrustRegistration.PhoneCheck(Config(), issuer, sender).Should().Be(ReviewPhoneCheck.VerifiedOnly);
    }

    [Fact]
    public void WherePhoneSignInAnswers503_ATypedPhoneStillWorks()
    {
        ReviewTrustRegistration.PhoneCheck(Config(), new UnavailablePhoneSessionIssuer(), new DisabledCodeSender())
            .Should().Be(ReviewPhoneCheck.TypedAllowed);
    }

    [Fact]
    public void TheSwitch_Overrides_EitherWay()
    {
        using var issuer = new LocalPhoneSessionIssuer("none", TimeProvider.System);
        var sender = new LocalCodeSender(Serilog.Core.Logger.None);

        ReviewTrustRegistration.PhoneCheck(Config((ReviewTrustRegistration.RequireVerifiedPhoneSwitch, "false")), issuer, sender)
            .Should().Be(ReviewPhoneCheck.TypedAllowed);
        ReviewTrustRegistration.PhoneCheck(Config((ReviewTrustRegistration.RequireVerifiedPhoneSwitch, "true")), new UnavailablePhoneSessionIssuer(), new DisabledCodeSender())
            .Should().Be(ReviewPhoneCheck.VerifiedOnly);
    }

    [Theory]
    [InlineData(null, null, true)]
    [InlineData("local", null, true)]
    [InlineData("test", null, true)]
    [InlineData("dev", null, false)]
    [InlineData("staging", null, false)]
    [InlineData("prod", null, false)]
    [InlineData(null, "promarket-dev-api", false)]
    [InlineData("local", "promarket-dev-api", false)]
    public void TheDevelopmentPepper_IsForLocalRunsAndTestsOnly(string? environment, string? lambda, bool development)
    {
        var values = new List<(string, string)>();
        if (environment is not null)
        {
            values.Add(("PROMARKET_ENVIRONMENT", environment));
        }

        if (lambda is not null)
        {
            values.Add(("AWS_LAMBDA_FUNCTION_NAME", lambda));
        }

        ReviewTrustRegistration.IsDevelopment(Config([.. values])).Should().Be(development);
    }
}
