using System.Text;
using FluentAssertions;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.Modules.Marketplace.Infrastructure;
using ProMarket.Platform.Modules.PlatformAdmin;
using Xunit;

namespace ProMarket.UnitTests.Security;

/// <summary>The operator's TOTP secret at rest, and the recovery-code format.</summary>
public sealed class OperatorMfaCipherTests
{
    private static readonly Guid OperatorId = Guid.CreateVersion7();

    private static async Task<byte[]> KeyAsync(string seed)
    {
        using var keys = new VerificationDataKeys(name => name == "VERIFICATION_DATA_KEY_V1" ? Convert.ToBase64String(Encoding.UTF8.GetBytes(seed.PadRight(32, 'x')[..32])) : null);
        return await OperatorMfaCipher.KeyAsync(keys, 1, CancellationToken.None);
    }

    [Fact]
    public async Task ASecret_RoundTrips_AndIsNotStoredAsPlainText()
    {
        var key = await KeyAsync("one");
        var secret = Encoding.ASCII.GetBytes("12345678901234567890");
        var stored = OperatorMfaCipher.Encrypt(key, secret, OperatorId, 1);

        stored.AsSpan().IndexOf(secret).Should().Be(-1);
        OperatorMfaCipher.Decrypt(key, stored, OperatorId, 1).Should().Equal(secret);
    }

    [Fact]
    public async Task ACopiedSecret_DoesNotOpenForAnotherOperator_OrKeyVersion_OrKey()
    {
        var key = await KeyAsync("one");
        var stored = OperatorMfaCipher.Encrypt(key, [1, 2, 3, 4], OperatorId, 1);

        FluentActions.Invoking(() => OperatorMfaCipher.Decrypt(key, stored, Guid.CreateVersion7(), 1)).Should().Throw<DomainRuleViolationException>().Which.Code.Should().Be("operator.mfa_unavailable");
        FluentActions.Invoking(() => OperatorMfaCipher.Decrypt(key, stored, OperatorId, 2)).Should().Throw<DomainRuleViolationException>();
        var other = await KeyAsync("two");
        FluentActions.Invoking(() => OperatorMfaCipher.Decrypt(other, stored, OperatorId, 1)).Should().Throw<DomainRuleViolationException>();
    }

    [Fact]
    public async Task ATamperedSecret_IsRefused()
    {
        var key = await KeyAsync("one");
        var stored = OperatorMfaCipher.Encrypt(key, [1, 2, 3, 4], OperatorId, 1);
        stored[^1] ^= 0xFF;
        FluentActions.Invoking(() => OperatorMfaCipher.Decrypt(key, stored, OperatorId, 1)).Should().Throw<DomainRuleViolationException>();
    }

    [Fact]
    public async Task TheDerivedKey_IsNotTheDataKey()
    {
        var raw = Encoding.UTF8.GetBytes("one".PadRight(32, 'x')[..32]);
        (await KeyAsync("one")).Should().NotEqual(raw).And.HaveCount(32);
    }

    [Theory]
    [InlineData("ABCDE-FGHJK", "ABCDEFGHJK")]
    [InlineData("abcde fghjk", "ABCDEFGHJK")]
    [InlineData("  a2c3d-4e5f6 ", "A2C3D4E5F6")]
    public void ARecoveryCode_IsReadWithoutCaseDashesOrSpaces(string typed, string expected) =>
        OperatorMfaService.NormalizeRecoveryCode(typed).Should().Be(expected);

    [Theory]
    [InlineData("")]
    [InlineData("ABCDE-FGHJ")]
    [InlineData("ABCDE-FGHJKL")]
    [InlineData("ABCDE-FGHJ0")]
    [InlineData("ABCDE-FGHJI")]
    public void NotARecoveryCode_IsNull(string typed) => OperatorMfaService.NormalizeRecoveryCode(typed).Should().BeNull();
}
