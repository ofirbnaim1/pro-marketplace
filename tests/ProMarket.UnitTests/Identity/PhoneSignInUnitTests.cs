using System.Text.Json;
using FluentAssertions;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using ProMarket.Api.DependencyInjection;
using ProMarket.Api.Identity.PhoneSignIn;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.Modules.Identity.PhoneSignIn;
using Xunit;

namespace ProMarket.UnitTests.Identity;

/// <summary>Phone sign-in's pieces that need no database (M-6, docs/56 section 3).</summary>
public sealed class PhoneSignInUnitTests
{
    [Theory]
    [InlineData("050-2345678", "+972502345678")]
    [InlineData("0502345678", "+972502345678")]
    [InlineData(" 050 234 5678 ", "+972502345678")]
    [InlineData("+972 50-234-5678", "+972502345678")]
    [InlineData("972502345678", "+972502345678")]
    [InlineData("052-7654321", "+972527654321")]
    public void IsraeliMobiles_BecomeE164(string input, string e164) =>
        IsraeliMobile.Normalize(input).Should().Be(e164);

    [Theory]
    [InlineData("03-1234567")]
    [InlineData("+12025550143")]
    [InlineData("+447700900123")]
    [InlineData("050")]
    [InlineData("")]
    [InlineData(null)]
    [InlineData("0502345678901234567890123456789012345")]
    [InlineData("050-1234567")] // An unassigned range: it was the screens' example until 2026-12-25.
    public void AnythingElse_IsPhoneInvalid(string? input)
    {
        var act = () => IsraeliMobile.Normalize(input);
        act.Should().Throw<DomainRuleViolationException>().Which.Code.Should().Be("phone.invalid");
    }

    [Fact]
    public void TheExampleInTheError_IsItselfAValidNumber()
    {
        var error = ((Action)(() => IsraeliMobile.Normalize("x"))).Should().Throw<DomainRuleViolationException>().Which.Message;
        var example = error.Split("like ")[1].TrimEnd('.');

        IsraeliMobile.Normalize(example).Should().Be("+972502345678");
    }

    [Fact]
    public void Masking_ShowsTheFirstThreeAndLastFourDigits()
    {
        IsraeliMobile.Mask("+972502345678").Should().Be("050-***-5678");
        IsraeliMobile.National("+972502345678").Should().Be("050-2345678");
    }

    [Fact]
    public void CodeHashes_DependOnTheKeyTheChallengeAndTheCode()
    {
        var key = new byte[32];
        var other = Enumerable.Repeat((byte)1, 32).ToArray();
        var challenge = Guid.NewGuid();
        var hash = PhoneSignInKey.HashCode(key, challenge, "123456");

        hash.Should().HaveCount(32);
        PhoneSignInKey.HashCode(key, challenge, "123456").Should().Equal(hash);
        PhoneSignInKey.HashCode(other, challenge, "123456").Should().NotEqual(hash);
        PhoneSignInKey.HashCode(key, Guid.NewGuid(), "123456").Should().NotEqual(hash);
        PhoneSignInKey.HashCode(key, challenge, "123457").Should().NotEqual(hash);
    }

    [Fact]
    public async Task TheKey_IsMissingWhenDeployedWithoutConfiguration_AndShortKeysAreRefused()
    {
        using var deployed = new PhoneSignInKey(_ => null, allowEphemeral: false);
        (await deployed.GetAsync(CancellationToken.None)).Should().BeNull();

        using var shortKey = new PhoneSignInKey(name => name == "PHONE_SIGN_IN_KEY" ? Convert.ToBase64String(new byte[16]) : null, allowEphemeral: false);
        (await shortKey.GetAsync(CancellationToken.None)).Should().BeNull();

        using var local = new PhoneSignInKey(_ => null, allowEphemeral: true);
        (await local.GetAsync(CancellationToken.None)).Should().HaveCount(32);
    }

    [Fact]
    public void TheWhatsAppBody_IsAnAuthenticationTemplateWithTheCodeInTheBodyAndTheCopyButton()
    {
        var settings = new WhatsAppCloudSettings("123", "/promarket/dev/whatsapp/token", "promarket_sign_in_code", "he", "v23.0");
        var json = JsonSerializer.SerializeToElement(WhatsAppCloudCodeSender.Body(settings, new OneTimeCodeMessage("+972502345678", "654321", DateTimeOffset.UtcNow, "he-IL")));

        json.GetProperty("messaging_product").GetString().Should().Be("whatsapp");
        json.GetProperty("to").GetString().Should().Be("972502345678");
        json.GetProperty("type").GetString().Should().Be("template");
        var template = json.GetProperty("template");
        template.GetProperty("name").GetString().Should().Be("promarket_sign_in_code");
        template.GetProperty("language").GetProperty("code").GetString().Should().Be("he");
        var components = template.GetProperty("components");
        components[0].GetProperty("type").GetString().Should().Be("body");
        components[0].GetProperty("parameters")[0].GetProperty("text").GetString().Should().Be("654321");
        components[1].GetProperty("sub_type").GetString().Should().Be("url");
        components[1].GetProperty("index").GetString().Should().Be("0");
        components[1].GetProperty("parameters")[0].GetProperty("text").GetString().Should().Be("654321");
    }

    [Fact]
    public void WhatsApp_IsUnavailableUntilConfigured()
    {
        using var http = new HttpClient();
        using var sender = new WhatsAppCloudCodeSender(http, WhatsAppCloudSettings.From(new ConfigurationBuilder().Build()), Serilog.Core.Logger.None);
        sender.IsAvailable.Should().BeFalse();
    }

    [Theory]
    [InlineData("AWS_LAMBDA_FUNCTION_NAME", "promarket-dev-api")]
    [InlineData("PROMARKET_ENVIRONMENT", "dev")]
    [InlineData("PROMARKET_ENVIRONMENT", "prod")]
    public void LocalPhoneSignIn_IsRefusedInADeployedEnvironment(string name, string value)
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { [PhoneSignInRegistration.LocalSwitch] = "true", [name] = value })
            .Build();
        var act = () => new ServiceCollection().AddPhoneSignIn(configuration);
        act.Should().Throw<InvalidOperationException>();

        var localSender = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["PHONE_CODE_SENDER"] = "local", [name] = value })
            .Build();
        var actSender = () => new ServiceCollection().AddPhoneSignIn(localSender);
        actSender.Should().Throw<InvalidOperationException>();
    }

    [Fact]
    public void ByDefault_PhoneSignInIsOff()
    {
        var services = new ServiceCollection().AddSingleton(TimeProvider.System);
        services.AddPhoneSignIn(new ConfigurationBuilder().Build());
        using var provider = services.BuildServiceProvider();

        provider.GetRequiredService<IOneTimeCodeSender>().IsAvailable.Should().BeFalse();
        provider.GetRequiredService<IPhoneSessionIssuer>().Validation.Should().BeNull();
    }

    [Fact]
    public async Task LocalSessions_Refresh_AndRefuseAnAccessTokenAsARefreshToken()
    {
        using var issuer = new LocalPhoneSessionIssuer("none", TimeProvider.System);
        var account = Guid.NewGuid();
        var session = await issuer.IssueAsync(account, "+972502345678", CancellationToken.None);

        session.Issuer.Should().Be(LocalPhoneSessionIssuer.Issuer);
        session.Subject.Should().Be($"phone-{account:N}");
        session.ExpiresIn.Should().Be(3600);

        var refreshed = await issuer.RefreshAsync(session.RefreshToken, CancellationToken.None);
        refreshed!.Subject.Should().Be(session.Subject);
        refreshed.RefreshToken.Should().Be(session.RefreshToken);

        (await issuer.RefreshAsync(session.AccessToken, CancellationToken.None)).Should().BeNull();
        using var other = new LocalPhoneSessionIssuer("none", TimeProvider.System);
        (await other.RefreshAsync(session.RefreshToken, CancellationToken.None)).Should().BeNull("another key did not sign it");
    }

    [Fact]
    public async Task TheLocalKeyFile_KeepsSessionsAcrossRestarts()
    {
        var file = Path.Combine(Path.GetTempPath(), $"promarket-phone-key-{Guid.NewGuid():N}.pem");
        try
        {
            using var first = new LocalPhoneSessionIssuer(file, TimeProvider.System);
            var session = await first.IssueAsync(Guid.NewGuid(), "+972502345678", CancellationToken.None);
            using var second = new LocalPhoneSessionIssuer(file, TimeProvider.System);
            (await second.RefreshAsync(session.RefreshToken, CancellationToken.None)).Should().NotBeNull();
        }
        finally
        {
            File.Delete(file);
        }
    }

    [Fact]
    public void Settings_KeepTheirDefaults_AndReadOverrides()
    {
        PhoneSignInSettings.From(_ => null).Should().Be(PhoneSignInSettings.Defaults);
        PhoneSignInSettings.Defaults.MaxAttempts.Should().Be(5);
        PhoneSignInSettings.Defaults.CodeLifetimeSeconds.Should().Be(300);
        PhoneSignInSettings.Defaults.ResendCooldownSeconds.Should().Be(60);
        PhoneSignInSettings.Defaults.SendsPerPhonePerDay.Should().Be(10);
        PhoneSignInSettings.Defaults.WrongCodesPerPhonePerDay.Should().Be(15);
        PhoneSignInSettings.From(name => name == "PhoneSignIn:SendsPerPhonePerDay" ? "4" : null).SendsPerPhonePerDay.Should().Be(4);
        PhoneSignInSettings.From(name => name == "PhoneSignIn:MaxAttempts" ? "3" : "nope").MaxAttempts.Should().Be(3);
    }
}
