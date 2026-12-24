using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;

namespace ProMarket.Api.Identity.PhoneSignIn;

/// <summary>Tokens for a person who proved their phone, shaped like the Cognito tokens the apps already keep.</summary>
public sealed record PhoneSession(string Issuer, string Subject, string AccessToken, string RefreshToken, int ExpiresIn);

/// <summary>How the API validates the access tokens of an issuer (the `phone` JWT scheme).</summary>
public sealed record PhoneTokenValidation(string Issuer, IReadOnlyCollection<string> ClientIds, SecurityKey? SigningKey, string? Authority);

/// <summary>
/// Turns a verified phone into a session (docs/56 section 3.4). The code check is the API's own
/// (<c>IPhoneSignInService</c>); the tokens come from here, so the rest of the API sees an ordinary access token with
/// an issuer, a `sub`, `token_use=access`, a `client_id` and `auth_time`.
/// <list type="bullet">
///   <item><see cref="LocalPhoneSessionIssuer"/>: development only. The API signs the tokens itself.</item>
///   <item><see cref="UnavailablePhoneSessionIssuer"/>: deployed environments until the Cognito phone pool with the
///   custom-challenge triggers exists (docs/56 section 3.5, needs the owner's approval with the WhatsApp cost).</item>
/// </list>
/// </summary>
public interface IPhoneSessionIssuer
{
    /// <summary>Null when phone sessions can't be made here; then phone sign-in answers 503 before any code is sent.</summary>
    PhoneTokenValidation? Validation { get; }

    Task<PhoneSession> IssueAsync(Guid accountId, string phoneE164, CancellationToken cancellationToken);

    /// <summary>A new access token for a refresh token this issuer made; null when it is not valid any more.</summary>
    Task<PhoneSession?> RefreshAsync(string refreshToken, CancellationToken cancellationToken);
}

public sealed class UnavailablePhoneSessionIssuer : IPhoneSessionIssuer
{
    public PhoneTokenValidation? Validation => null;

    public Task<PhoneSession> IssueAsync(Guid accountId, string phoneE164, CancellationToken cancellationToken) =>
        throw new InvalidOperationException("Phone sessions are not available in this environment.");

    public Task<PhoneSession?> RefreshAsync(string refreshToken, CancellationToken cancellationToken) => Task.FromResult<PhoneSession?>(null);
}

/// <summary>
/// Local development only (refused at startup in a deployed environment): the API signs RS256 access tokens (one hour)
/// and refresh tokens (30 days) with a key kept in a file outside the repository
/// (`PHONE_SIGN_IN_LOCAL_KEY_FILE`, by default under the user's local application data; `none` keeps it in memory),
/// so a restart of the API doesn't sign the developer out.
/// </summary>
public sealed class LocalPhoneSessionIssuer : IPhoneSessionIssuer, IDisposable
{
    public const string Issuer = "urn:promarket:local-phone-sign-in";
    public const string ClientId = "promarket-local-phone";

    private static readonly TimeSpan AccessLifetime = TimeSpan.FromHours(1);
    private static readonly TimeSpan RefreshLifetime = TimeSpan.FromDays(30);

    private readonly RSA rsa;
    private readonly RsaSecurityKey key;
    private readonly TimeProvider clock;

    public LocalPhoneSessionIssuer(string? keyFile, TimeProvider clock)
    {
        this.clock = clock;
        rsa = LoadOrCreate(keyFile);
        key = new RsaSecurityKey(rsa) { KeyId = "local-phone-sign-in" };
        Validation = new PhoneTokenValidation(Issuer, [ClientId], key, null);
    }

    public PhoneTokenValidation? Validation { get; }

    public static string DefaultKeyFile() =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData, Environment.SpecialFolderOption.Create), "promarket", "local-phone-sign-in-key.pem");

    public Task<PhoneSession> IssueAsync(Guid accountId, string phoneE164, CancellationToken cancellationToken) =>
        Task.FromResult(Issue(SubjectOf(accountId), phoneE164, clock.GetUtcNow()));

    public async Task<PhoneSession?> RefreshAsync(string refreshToken, CancellationToken cancellationToken)
    {
        var result = await new JsonWebTokenHandler().ValidateTokenAsync(refreshToken, new TokenValidationParameters
        {
            ValidIssuer = Issuer,
            ValidateAudience = false,
            IssuerSigningKey = key,
            ValidAlgorithms = [SecurityAlgorithms.RsaSha256],
            ClockSkew = TimeSpan.FromMinutes(1)
        });
        if (!result.IsValid
            || ClaimOf(result, "token_use") as string != "refresh"
            || ClaimOf(result, "sub") is not string subject
            || ClaimOf(result, "username") is not string phone)
        {
            return null;
        }

        var authTime = ClaimOf(result, "auth_time") is { } value
            && long.TryParse(Convert.ToString(value, CultureInfo.InvariantCulture), NumberStyles.Integer, CultureInfo.InvariantCulture, out var seconds)
                ? DateTimeOffset.FromUnixTimeSeconds(seconds)
                : clock.GetUtcNow();
        var renewed = Issue(subject, phone, authTime);
        // The refresh token stays the one the app has (as Cognito does without rotation).
        return renewed with { RefreshToken = refreshToken };
    }

    public void Dispose() => rsa.Dispose();

    private static object? ClaimOf(TokenValidationResult result, string name) =>
        result.Claims.TryGetValue(name, out var value) ? value : null;

    private static string SubjectOf(Guid accountId) => $"phone-{accountId:N}";

    private PhoneSession Issue(string subject, string phoneE164, DateTimeOffset authTime)
    {
        var now = clock.GetUtcNow();
        var access = Token(subject, phoneE164, "access", authTime, now, AccessLifetime);
        var refresh = Token(subject, phoneE164, "refresh", authTime, now, RefreshLifetime);
        return new PhoneSession(Issuer, subject, access, refresh, (int)AccessLifetime.TotalSeconds);
    }

    private string Token(string subject, string phoneE164, string use, DateTimeOffset authTime, DateTimeOffset now, TimeSpan lifetime) =>
        new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = Issuer,
            Subject = new ClaimsIdentity(
            [
                new Claim("sub", subject),
                new Claim("username", phoneE164),
                new Claim("token_use", use),
                new Claim("client_id", ClientId),
                new Claim("jti", Guid.NewGuid().ToString("N")),
                new Claim("auth_time", authTime.ToUnixTimeSeconds().ToString(CultureInfo.InvariantCulture), ClaimValueTypes.Integer64)
            ]),
            NotBefore = now.UtcDateTime.AddSeconds(-5),
            IssuedAt = now.UtcDateTime,
            Expires = now.UtcDateTime.Add(lifetime),
            SigningCredentials = new SigningCredentials(key, SecurityAlgorithms.RsaSha256)
        });

    private static RSA LoadOrCreate(string? keyFile)
    {
        var rsa = RSA.Create(2048);
        if (string.IsNullOrWhiteSpace(keyFile) || string.Equals(keyFile, "none", StringComparison.OrdinalIgnoreCase))
        {
            return rsa;
        }

        try
        {
            if (File.Exists(keyFile))
            {
                rsa.ImportFromPem(File.ReadAllText(keyFile));
                return rsa;
            }

            Directory.CreateDirectory(Path.GetDirectoryName(keyFile)!);
            File.WriteAllText(keyFile, rsa.ExportPkcs8PrivateKeyPem());
            if (!OperatingSystem.IsWindows())
            {
                File.SetUnixFileMode(keyFile, UnixFileMode.UserRead | UnixFileMode.UserWrite);
            }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or CryptographicException or ArgumentException)
        {
            // An unreadable or unwritable file: a key for this process only (a restart signs the developer out).
        }

        return rsa;
    }
}
