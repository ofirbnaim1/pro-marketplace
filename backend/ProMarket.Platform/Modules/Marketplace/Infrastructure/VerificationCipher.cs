using System.Collections.Concurrent;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using Amazon.Runtime;
using Amazon.SimpleSystemsManagement;
using Amazon.SimpleSystemsManagement.Model;
using ProMarket.Platform.BuildingBlocks.Errors;

namespace ProMarket.Platform.Modules.Marketplace.Infrastructure;

/// <summary>
/// The data keys for a business's verification numbers (docs/55 section 5, ADR-0026's pattern): 32 random bytes per
/// version. Deployed: an SSM SecureString per version under VERIFICATION_DATA_KEY_PARAMETER_PREFIX, written by a
/// person, read once and kept in memory. Tests and explicit local runs: VERIFICATION_DATA_KEY_V{n} as base64. A local
/// run with neither (PROMARKET_ENVIRONMENT unset or `local`) uses a fixed development key, so the stack works without
/// set-up; that key never protects real numbers. Anything else that cannot be read fails closed with 503
/// `verification.key_unavailable`. The key is never logged.
/// </summary>
public interface IVerificationDataKeys
{
    int CurrentVersion { get; }

    Task<byte[]> GetAsync(int version, CancellationToken cancellationToken);
}

public sealed class VerificationDataKeys(Func<string, string?> setting, Func<string, CancellationToken, Task<string>>? readParameter = null) : IVerificationDataKeys, IDisposable
{
    public const int KeyBytes = 32;

    private readonly ConcurrentDictionary<int, byte[]> keys = new();
    private readonly SemaphoreSlim gate = new(1, 1);

    public int CurrentVersion =>
        int.TryParse(setting("VERIFICATION_DATA_KEY_CURRENT_VERSION"), NumberStyles.None, CultureInfo.InvariantCulture, out var version) && version >= 1 ? version : 1;

    public void Dispose() => gate.Dispose();

    public async Task<byte[]> GetAsync(int version, CancellationToken cancellationToken)
    {
        if (keys.TryGetValue(version, out var cached))
        {
            return cached;
        }

        await gate.WaitAsync(cancellationToken);
        try
        {
            if (keys.TryGetValue(version, out cached))
            {
                return cached;
            }

            var key = await ReadAsync(version, cancellationToken);
            keys[version] = key;
            return key;
        }
        finally
        {
            gate.Release();
        }
    }

    public static DomainRuleViolationException Unavailable() =>
        new(ViolationKind.ServiceUnavailable, "verification.key_unavailable", "Verification numbers cannot be opened right now.");

    private async Task<byte[]> ReadAsync(int version, CancellationToken cancellationToken)
    {
        if (setting(string.Create(CultureInfo.InvariantCulture, $"VERIFICATION_DATA_KEY_V{version}")) is { Length: > 0 } local)
        {
            return Decode(local);
        }

        if (setting("VERIFICATION_DATA_KEY_PARAMETER_PREFIX") is { Length: > 0 } prefix)
        {
            try
            {
                return Decode(await (readParameter ?? ReadSsmAsync)(string.Create(CultureInfo.InvariantCulture, $"{prefix}{version}"), cancellationToken));
            }
            catch (Exception exception) when (exception is AmazonServiceException or AmazonClientException or HttpRequestException)
            {
                throw Unavailable();
            }
        }

        if (setting("PROMARKET_ENVIRONMENT") is null or "" or "local")
        {
            return SHA256.HashData(Encoding.UTF8.GetBytes(string.Create(CultureInfo.InvariantCulture, $"promarket-local-development-verification-key-v{version}")));
        }

        throw Unavailable();
    }

    private static async Task<string> ReadSsmAsync(string name, CancellationToken cancellationToken)
    {
        using var ssm = new AmazonSimpleSystemsManagementClient();
        return (await ssm.GetParameterAsync(new GetParameterRequest { Name = name, WithDecryption = true }, cancellationToken)).Parameter.Value;
    }

    private static byte[] Decode(string value)
    {
        try
        {
            var key = Convert.FromBase64String(value);
            return key.Length == KeyBytes ? key : throw Unavailable();
        }
        catch (FormatException)
        {
            throw Unavailable();
        }
    }
}

/// <summary>
/// AES-256-GCM for one verification number. The stored value is `[0x01][nonce 12][ciphertext][tag 16]`; the associated
/// data binds it to the business, the column and the key version, so a ciphertext copied elsewhere does not open. Any
/// failure throws `verification.key_unavailable` (fail closed); the message never carries the value.
/// </summary>
public static class VerificationCipher
{
    private const byte Format = 0x01;
    private const int NonceBytes = 12;
    private const int TagBytes = 16;

    public static byte[] Encrypt(byte[] key, string plaintext, Guid organizationId, string column, int keyVersion)
    {
        var data = Encoding.UTF8.GetBytes(plaintext);
        var result = new byte[1 + NonceBytes + data.Length + TagBytes];
        result[0] = Format;
        var nonce = result.AsSpan(1, NonceBytes);
        RandomNumberGenerator.Fill(nonce);
        using var aes = new AesGcm(key, TagBytes);
        aes.Encrypt(nonce, data, result.AsSpan(1 + NonceBytes, data.Length), result.AsSpan(1 + NonceBytes + data.Length, TagBytes), AssociatedData(organizationId, column, keyVersion));
        return result;
    }

    public static string Decrypt(byte[] key, byte[] stored, Guid organizationId, string column, int keyVersion)
    {
        if (stored.Length < 1 + NonceBytes + TagBytes || stored[0] != Format)
        {
            throw VerificationDataKeys.Unavailable();
        }

        var length = stored.Length - 1 - NonceBytes - TagBytes;
        var data = new byte[length];
        try
        {
            using var aes = new AesGcm(key, TagBytes);
            aes.Decrypt(stored.AsSpan(1, NonceBytes), stored.AsSpan(1 + NonceBytes, length), stored.AsSpan(1 + NonceBytes + length, TagBytes), data, AssociatedData(organizationId, column, keyVersion));
        }
        catch (CryptographicException)
        {
            throw VerificationDataKeys.Unavailable();
        }

        return Encoding.UTF8.GetString(data);
    }

    private static byte[] AssociatedData(Guid organizationId, string column, int keyVersion) =>
        Encoding.UTF8.GetBytes(string.Create(CultureInfo.InvariantCulture, $"promarket.verification.v1|{organizationId:D}|{column}|{keyVersion}"));
}
