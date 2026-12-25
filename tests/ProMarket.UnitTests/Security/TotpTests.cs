using System.Text;
using FluentAssertions;
using ProMarket.Platform.BuildingBlocks.Security;
using Xunit;

namespace ProMarket.UnitTests.Security;

/// <summary>The operator's authenticator-app codes (RFC 6238) and base32 (RFC 4648).</summary>
public sealed class TotpTests
{
    // RFC 6238 appendix B, SHA-1 secret "12345678901234567890"; the RFC lists 8 digits, these are the last 6.
    private static readonly byte[] RfcSecret = Encoding.ASCII.GetBytes("12345678901234567890");

    [Theory]
    [InlineData(59L, "287082")]
    [InlineData(1111111109L, "081804")]
    [InlineData(1111111111L, "050471")]
    [InlineData(1234567890L, "005924")]
    [InlineData(2000000000L, "279037")]
    public void TheCode_MatchesTheRfcVectors(long unixSeconds, string expected) =>
        Totp.Code(RfcSecret, DateTimeOffset.FromUnixTimeSeconds(unixSeconds)).Should().Be(expected);

    [Fact]
    public void Verify_AcceptsOneStepOfDrift_ButNotTwo()
    {
        var now = DateTimeOffset.FromUnixTimeSeconds(1234567890);
        Totp.Verify(RfcSecret, Totp.Code(RfcSecret, now.AddSeconds(-30)), now).Should().NotBeNull();
        Totp.Verify(RfcSecret, Totp.Code(RfcSecret, now.AddSeconds(30)), now).Should().NotBeNull();
        Totp.Verify(RfcSecret, Totp.Code(RfcSecret, now.AddSeconds(-90)), now).Should().BeNull();
    }

    [Fact]
    public void Verify_NeverAcceptsAStepTwice()
    {
        var now = DateTimeOffset.FromUnixTimeSeconds(1234567890);
        var step = Totp.Verify(RfcSecret, Totp.Code(RfcSecret, now), now);
        step.Should().Be(Totp.StepOf(now));
        Totp.Verify(RfcSecret, Totp.Code(RfcSecret, now), now, step.Value).Should().BeNull();
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("12345")]
    [InlineData("1234567")]
    [InlineData("abcdef")]
    public void Verify_RefusesAMalformedCode(string? code) =>
        Totp.Verify(RfcSecret, code, DateTimeOffset.FromUnixTimeSeconds(1234567890)).Should().BeNull();

    [Fact]
    public void Verify_IgnoresASpaceInTheMiddle() =>
        Totp.Verify(RfcSecret, "005 924", DateTimeOffset.FromUnixTimeSeconds(1234567890)).Should().NotBeNull();

    [Fact]
    public void Base32_MatchesTheRfcVectors()
    {
        Totp.ToBase32(Encoding.ASCII.GetBytes("foobar")).Should().Be("MZXW6YTBOI");
        Totp.ToBase32(Encoding.ASCII.GetBytes("fooba")).Should().Be("MZXW6YTB");
        Totp.ToBase32(Encoding.ASCII.GetBytes("12345678901234567890")).Should().Be("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    }

    [Fact]
    public void ProvisioningUri_CarriesTheSecretAndTheIssuer()
    {
        var uri = Totp.ProvisioningUri("ProMarket", "kris@example.com", RfcSecret);
        uri.Should().StartWith("otpauth://totp/ProMarket:kris%40example.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=ProMarket");
        uri.Should().Contain("digits=6").And.Contain("period=30");
    }

    [Fact]
    public void ANewSecret_IsTwentyRandomBytes()
    {
        var a = Totp.NewSecret();
        a.Should().HaveCount(20);
        a.Should().NotEqual(Totp.NewSecret());
    }
}
