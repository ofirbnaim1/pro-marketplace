using System.Security.Cryptography;
using System.Text;
using Amazon.SimpleSystemsManagement;
using Amazon.SimpleSystemsManagement.Model;
using ProMarket.Platform.BuildingBlocks.Errors;

namespace ProMarket.Platform.Modules.Marketplace.Infrastructure;

/// <summary>
/// The server secret that review requests' phone hashes are keyed with (docs/55 section 8, SEC-1 F-7). Israeli mobile
/// numbers are about 10^7 values, so a hash keyed only by the (not secret) business id could be reversed from a copy of
/// <c>marketplace.review_requests</c> in seconds; with this pepper, a copy of the database alone reveals nothing.
/// <list type="bullet">
///   <item>Deployed: the SSM SecureString named by <c>REVIEW_PHONE_PEPPER_PARAMETER</c>
///   (<c>/promarket/&lt;env&gt;/review-phone-pepper</c>, 32+ random bytes as base64, written by a person; docs/58 E-1).
///   Read once, kept in memory. Missing: review requests by phone answer 503 <c>review_request.unavailable</c>.</item>
///   <item>Local runs and tests only (<paramref name="development"/>): <c>REVIEW_PHONE_PEPPER</c> as base64, else a
///   fixed, public development value, so links made before a restart still open.</item>
/// </list>
/// Changing the pepper orphans the open links of the last 30 days: their customers get a new link.
/// </summary>
public sealed class ReviewPhonePepper(Func<string, string?> setting, bool development) : IDisposable
{
    public const string ParameterSetting = "REVIEW_PHONE_PEPPER_PARAMETER";
    public const string InlineSetting = "REVIEW_PHONE_PEPPER";

    /// <summary>Public on purpose: never a secret, and refused outside local runs and tests.</summary>
    private static readonly byte[] DevelopmentValue = SHA256.HashData(Encoding.UTF8.GetBytes("promarket.review-phone-pepper.development-only"));

    private readonly SemaphoreSlim gate = new(1, 1);
    private byte[]? pepper;
    private DateTimeOffset nextTry = DateTimeOffset.MinValue;

    public void Dispose() => gate.Dispose();

    /// <summary>The pepper, or 503 <c>review_request.unavailable</c> when this environment has none.</summary>
    public async Task<byte[]> RequireAsync(CancellationToken cancellationToken) =>
        await GetAsync(cancellationToken)
        ?? throw new DomainRuleViolationException(ViolationKind.ServiceUnavailable, "review_request.unavailable", "Review links by phone are not available right now.");

    public async Task<byte[]?> GetAsync(CancellationToken cancellationToken)
    {
        if (pepper is not null || DateTimeOffset.UtcNow < nextTry)
        {
            return pepper;
        }

        await gate.WaitAsync(cancellationToken);
        try
        {
            if (pepper is null && DateTimeOffset.UtcNow >= nextTry)
            {
                pepper = await ReadAsync(cancellationToken);
                nextTry = DateTimeOffset.UtcNow.AddMinutes(10);
            }

            return pepper;
        }
        finally
        {
            gate.Release();
        }
    }

    private async Task<byte[]?> ReadAsync(CancellationToken cancellationToken)
    {
        if (setting(ParameterSetting) is { Length: > 0 } name)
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

        if (!development)
        {
            return null;
        }

        return setting(InlineSetting) is { Length: > 0 } inline ? Decode(inline) : DevelopmentValue;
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
