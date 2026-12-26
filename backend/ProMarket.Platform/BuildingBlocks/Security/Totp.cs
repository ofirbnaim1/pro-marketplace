using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace ProMarket.Platform.BuildingBlocks.Security;

/// <summary>
/// Time-based one-time passwords (RFC 6238, HMAC-SHA1, 6 digits, 30 seconds), the format every authenticator app
/// understands, and the base32 text those apps take as a secret (RFC 4648). Free, no vendor. Used for the operator's
/// second factor (docs/security/security-procedures.md).
/// </summary>
public static class Totp
{
    public const int SecretBytes = 20;
    public const int Digits = 6;
    public const int PeriodSeconds = 30;

    private const string Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

    public static byte[] NewSecret() => RandomNumberGenerator.GetBytes(SecretBytes);

    /// <summary>The code for the 30-second step that holds <paramref name="at"/>.</summary>
    public static string Code(ReadOnlySpan<byte> secret, DateTimeOffset at) => CodeForStep(secret, StepOf(at));

    public static long StepOf(DateTimeOffset at) => at.ToUnixTimeSeconds() / PeriodSeconds;

    /// <summary>
    /// The step a <paramref name="code"/> matches within one step either side of <paramref name="at"/> (clock drift),
    /// or null. Steps at or before <paramref name="lastUsedStep"/> never match, so a code works once.
    /// </summary>
    public static long? Verify(ReadOnlySpan<byte> secret, string? code, DateTimeOffset at, long lastUsedStep = -1)
    {
        var normalized = new string((code ?? string.Empty).Where(char.IsAsciiDigit).ToArray());
        if (normalized.Length != Digits)
        {
            return null;
        }

        var current = StepOf(at);
        long? matched = null;
        for (var step = current - 1; step <= current + 1; step++)
        {
            // Every step is compared, so the time taken does not tell which one matched.
            var equal = CryptographicOperations.FixedTimeEquals(
                Encoding.ASCII.GetBytes(CodeForStep(secret, step)),
                Encoding.ASCII.GetBytes(normalized));
            if (equal && step > lastUsedStep)
            {
                matched = step;
            }
        }

        return matched;
    }

    public static string CodeForStep(ReadOnlySpan<byte> secret, long step)
    {
        Span<byte> counter = stackalloc byte[8];
        System.Buffers.Binary.BinaryPrimitives.WriteInt64BigEndian(counter, step);
        Span<byte> hash = stackalloc byte[20];
        // HMAC-SHA1 is what RFC 6238 and every authenticator app use; as an HMAC (not a plain hash) it is not weakened by SHA-1 collisions.
#pragma warning disable CA5350
        HMACSHA1.HashData(secret, counter, hash);
#pragma warning restore CA5350
        var offset = hash[^1] & 0x0F;
        var binary = ((hash[offset] & 0x7F) << 24) | (hash[offset + 1] << 16) | (hash[offset + 2] << 8) | hash[offset + 3];
        return (binary % 1_000_000).ToString("D6", CultureInfo.InvariantCulture);
    }

    public static string ToBase32(ReadOnlySpan<byte> data)
    {
        var builder = new StringBuilder((data.Length * 8 + 4) / 5);
        var buffer = 0;
        var bits = 0;
        foreach (var b in data)
        {
            buffer = (buffer << 8) | b;
            bits += 8;
            while (bits >= 5)
            {
                builder.Append(Alphabet[(buffer >> (bits - 5)) & 31]);
                bits -= 5;
            }
        }

        if (bits > 0)
        {
            builder.Append(Alphabet[(buffer << (5 - bits)) & 31]);
        }

        return builder.ToString();
    }

    /// <summary>The `otpauth://` link an authenticator app opens (the secret as base32, no padding).</summary>
    public static string ProvisioningUri(string issuer, string account, ReadOnlySpan<byte> secret) =>
        string.Create(
            CultureInfo.InvariantCulture,
            $"otpauth://totp/{Uri.EscapeDataString(issuer)}:{Uri.EscapeDataString(account)}?secret={ToBase32(secret)}&issuer={Uri.EscapeDataString(issuer)}&algorithm=SHA1&digits={Digits}&period={PeriodSeconds}");
}
