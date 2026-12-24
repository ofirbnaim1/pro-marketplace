using System.Security.Cryptography;
using System.Text;
using Amazon.SimpleSystemsManagement;
using Amazon.SimpleSystemsManagement.Model;

namespace ProMarket.Platform.Modules.Identity.PhoneSignIn;

/// <summary>
/// The server key that sign-in codes are hashed under (HMAC-SHA256), so a copy of the database can't be searched for
/// the million possible codes. Deployed: the SSM SecureString named by PHONE_SIGN_IN_KEY_PARAMETER (a human writes
/// 32+ random bytes, base64; the name only is configuration). Locally and in tests: PHONE_SIGN_IN_KEY as base64, or,
/// when <paramref name="allowEphemeral"/> (local development), a random key for this process: codes in flight die
/// with the process, which is fine for five-minute codes. No key in a deployed environment: phone sign-in is off.
/// </summary>
public sealed class PhoneSignInKey(Func<string, string?> setting, bool allowEphemeral) : IDisposable
{
    private readonly SemaphoreSlim gate = new(1, 1);
    private byte[]? key;
    private DateTimeOffset nextTry = DateTimeOffset.MinValue;

    public void Dispose() => gate.Dispose();

    public async Task<byte[]?> GetAsync(CancellationToken cancellationToken)
    {
        if (key is not null || DateTimeOffset.UtcNow < nextTry)
        {
            return key;
        }

        await gate.WaitAsync(cancellationToken);
        try
        {
            if (key is null && DateTimeOffset.UtcNow >= nextTry)
            {
                key = await ReadAsync(cancellationToken);
                nextTry = DateTimeOffset.UtcNow.AddMinutes(10);
            }

            return key;
        }
        finally
        {
            gate.Release();
        }
    }

    /// <summary>HMAC-SHA256 of the code bound to its challenge, so one row's hash says nothing about another's.</summary>
    public static byte[] HashCode(byte[] key, Guid challengeId, string code) =>
        HMACSHA256.HashData(key, Encoding.UTF8.GetBytes($"promarket.phone-code|{challengeId:N}|{code}"));

    private async Task<byte[]?> ReadAsync(CancellationToken cancellationToken)
    {
        if (setting("PHONE_SIGN_IN_KEY") is { Length: > 0 } inline)
        {
            return Decode(inline);
        }

        if (setting("PHONE_SIGN_IN_KEY_PARAMETER") is { Length: > 0 } name)
        {
            using var ssm = new AmazonSimpleSystemsManagementClient();
            try
            {
                var response = await ssm.GetParameterAsync(new GetParameterRequest { Name = name, WithDecryption = true }, cancellationToken);
                return Decode(response.Parameter.Value);
            }
            catch (ParameterNotFoundException)
            {
                return null;
            }
        }

        return allowEphemeral ? RandomNumberGenerator.GetBytes(32) : null;
    }

    private static byte[]? Decode(string value)
    {
        try
        {
            var bytes = Convert.FromBase64String(value.Trim());
            return bytes.Length >= 32 ? bytes : null;
        }
        catch (FormatException)
        {
            return null;
        }
    }
}
