using System.Collections.Concurrent;
using System.Globalization;
using System.Net;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;
using Microsoft.IdentityModel.Tokens;
using ProMarket.Api.DependencyInjection;
using ProMarket.Platform.Modules.Identity.Application;

namespace ProMarket.Api.LocalDevelopment;

/// <summary>A fictional person the local sign-in page offers (seeded by tools/database/seed-local-demo-accounts.sql).</summary>
public sealed record LocalDemoUser(string Subject, string Email, string Label, string Description);

/// <summary>
/// Local development only (<see cref="LocalDevelopmentMode"/>): a stand-in for the Cognito Hosted UI, so both apps sign
/// in on a developer machine with no AWS account and no change to their code. The apps point
/// `VITE_COGNITO_DOMAIN` at `/local-auth`; this serves the same routes the apps call on Cognito
/// (`oauth2/authorize`, `signup`, `oauth2/token` with PKCE and refresh, `oauth2/revoke`, `logout`), with a page that
/// signs in as one of the demo people or as any email. The API signs RS256 access tokens shaped like Cognito's
/// (`sub`, `username`, `token_use`, `client_id`, `auth_time`). As with Cognito's two pools (ADR-0023), the client
/// decides the scheme: the apps' clients are accepted only on the customer scheme and <see cref="OperatorWebClientId"/>
/// (the console's `/operator/login`, task OPS-1) only on the operator scheme, so the demo operator reaches
/// `/api/v1/platform/*` with an operator sign-in and a console token never does.
/// </summary>
public static class LocalSignIn
{
    public const string Issuer = "urn:promarket:local-sign-in";
    public const string ClientWebClientId = "local-client-web";
    public const string AdminWebClientId = "local-admin-web";

    /// <summary>The stand-in for the operator pool's `platform-admin-web` client (task OPS-1).</summary>
    public const string OperatorWebClientId = "local-operator-web";
    public const string RoutePrefix = "/local-auth";

    /// <summary>The demo operator, registered in platform_admin.operators by the local seed.</summary>
    public const string OperatorSubject = "local-demo-operator";

    public static readonly IReadOnlyList<LocalDemoUser> DemoUsers =
    [
        new("local-demo-customer", "dana.demo@example.com", "דנה, לקוחה", "פניות, צ׳אט וכתיבת ביקורת"),
        new("local-demo-pro", "avi.demo@example.com", "אבי, בעל מקצוע", "בעלים של \"קור השרון מיזוג אוויר\": פניות, ביקורות ודף העסק"),
        new(OperatorSubject, "operator.demo@example.com", "צוות ProMarket, מפעיל", "תורי אימות עסקים ודיווחים על ביקורות (/operator)"),
        new("local-demo-customer-2", "yossi.demo@example.com", "יוסי, לקוח נוסף", "לקוח שני, לבדיקות בין שני משתמשים"),
        new("local-demo-pro-2", "ronit.demo@example.com", "רונית, בעלת עסק בהמתנה לאימות", "בעלים של \"קשר חשמל\", שעדיין לא עבר אימות"),
    ];

    /// <summary>Registers local sign-in when <see cref="LocalDevelopmentMode.SignInEnabled"/>; otherwise nothing.</summary>
    public static IServiceCollection AddLocalSignIn(this IServiceCollection services, IConfiguration configuration)
    {
        if (!LocalDevelopmentMode.SignInEnabled(configuration))
        {
            return services;
        }

        var issuer = new LocalTokenIssuer(configuration["PROMARKET_LOCAL_SIGN_IN_KEY_FILE"] is { Length: > 0 } file ? file : LocalTokenIssuer.DefaultKeyFile());
        services.AddSingleton(issuer);
        services.AddSingleton<ICognitoUserReader, LocalUserReader>();
        services.AddSingleton<ICognitoUserDeleter, LocalUserDeleter>();

        foreach (var (scheme, clientIds) in new (string, string[])[]
                 {
                     (CognitoAuthentication.CustomerScheme, [ClientWebClientId, AdminWebClientId]),
                     (CognitoAuthentication.OperatorScheme, [OperatorWebClientId])
                 })
        {
            services.Configure<CognitoOptions>(scheme, options =>
            {
                options.Issuer = Issuer;
                options.ClientIds = clientIds;
            });
            services.Configure<JwtBearerOptions>(scheme, jwt =>
            {
                // Configure, not PostConfigure: runs after CognitoAuthentication's and before JwtBearer's own
                // post-configure, which would refuse a non-HTTPS authority. The key is in this process: no JWKS.
                jwt.Authority = null;
                jwt.Configuration = new OpenIdConnectConfiguration { Issuer = Issuer };
                jwt.Configuration.SigningKeys.Add(issuer.Key);
                jwt.TokenValidationParameters.ValidIssuer = Issuer;
                jwt.TokenValidationParameters.IssuerSigningKey = issuer.Key;
            });
        }

        return services;
    }

    /// <summary>Maps the local Hosted UI routes when local sign-in is on.</summary>
    public static IEndpointRouteBuilder MapLocalSignIn(this IEndpointRouteBuilder endpoints)
    {
        var issuer = endpoints.ServiceProvider.GetService<LocalTokenIssuer>();
        if (issuer is null)
        {
            return endpoints;
        }

        var codes = new ConcurrentDictionary<string, PendingCode>(StringComparer.Ordinal);
        var group = endpoints.MapGroup(RoutePrefix).AllowAnonymous().ExcludeFromDescription();

        group.MapGet("/oauth2/authorize", (HttpContext context) => ChooserPage(context, null));
        group.MapGet("/signup", (HttpContext context) => ChooserPage(context, null));
        // Cognito's step-up path (`/logout` with `response_type=code`) asks again; a plain logout goes back to the app.
        group.MapGet("/logout", (HttpContext context) =>
            context.Request.Query.ContainsKey("response_type")
                ? ChooserPage(context, null)
                : Results.Redirect(SafeLocalUri(context.Request.Query["logout_uri"]) ?? "/"));

        group.MapGet("/choose", (HttpContext context) =>
        {
            var query = context.Request.Query;
            var redirectUri = SafeLocalUri(query["redirect_uri"]);
            var clientId = query["client_id"].ToString();
            if (redirectUri is null || !IsClient(clientId))
            {
                return Results.BadRequest("Unknown client or a redirect_uri outside localhost.");
            }

            var user = DemoUsers.FirstOrDefault(u => u.Subject == query["user"].ToString());
            var email = query["email"].ToString().Trim().ToLowerInvariant();
            if (user is null && !IsEmail(email))
            {
                return ChooserPage(context, "כתובת האימייל לא תקינה.");
            }

            var subject = user?.Subject ?? "local-" + Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(email)))[..24];
            var code = Base64UrlEncoder.Encode(RandomNumberGenerator.GetBytes(32));
            codes[code] = new PendingCode(subject, user?.Email ?? email, clientId, redirectUri, query["code_challenge"].ToString(), DateTimeOffset.UtcNow.AddMinutes(5));
            var separator = redirectUri.Contains('?', StringComparison.Ordinal) ? '&' : '?';
            return Results.Redirect($"{redirectUri}{separator}code={Uri.EscapeDataString(code)}&state={Uri.EscapeDataString(query["state"].ToString())}");
        });

        group.MapPost("/oauth2/token", async (HttpContext context) =>
        {
            var form = await context.Request.ReadFormAsync(context.RequestAborted);
            var clientId = form["client_id"].ToString();
            if (!IsClient(clientId))
            {
                return TokenError("invalid_client");
            }

            if (form["grant_type"] == "authorization_code")
            {
                if (!codes.TryRemove(form["code"].ToString(), out var pending)
                    || pending.ExpiresAt < DateTimeOffset.UtcNow
                    || pending.ClientId != clientId
                    || pending.RedirectUri != form["redirect_uri"].ToString()
                    || (pending.Challenge.Length > 0 && Base64UrlEncoder.Encode(SHA256.HashData(Encoding.ASCII.GetBytes(form["code_verifier"].ToString()))) != pending.Challenge))
                {
                    return TokenError("invalid_grant");
                }

                return Results.Json(issuer.Issue(pending.Subject, pending.Email, clientId, DateTimeOffset.UtcNow, includeRefresh: true));
            }

            if (form["grant_type"] == "refresh_token")
            {
                var refreshed = await issuer.RefreshAsync(form["refresh_token"].ToString(), clientId);
                return refreshed is null ? TokenError("invalid_grant") : Results.Json(refreshed);
            }

            return TokenError("unsupported_grant_type");
        }).DisableAntiforgery();

        group.MapPost("/oauth2/revoke", () => Results.Ok()).DisableAntiforgery();
        return endpoints;
    }

    private static IResult TokenError(string error) => Results.Json(new { error }, statusCode: StatusCodes.Status400BadRequest);

    private static bool IsClient(string clientId) => clientId is ClientWebClientId or AdminWebClientId or OperatorWebClientId;

    private static bool IsEmail(string email) =>
        email.Length is > 3 and <= 254 && email.IndexOf('@', StringComparison.Ordinal) is > 0 && !email.Any(char.IsWhiteSpace);

    /// <summary>Only http(s) URLs on localhost or 127.0.0.1: this page never sends a code anywhere else.</summary>
    private static string? SafeLocalUri(string? value) =>
        Uri.TryCreate(value, UriKind.Absolute, out var uri)
        && uri.Scheme is "http" or "https"
        && (uri.IsLoopback || uri.Host.EndsWith(".localhost", StringComparison.OrdinalIgnoreCase))
            ? uri.ToString()
            : null;

    private static IResult ChooserPage(HttpContext context, string? error)
    {
        var query = context.Request.Query;
        if (SafeLocalUri(query["redirect_uri"]) is null || !IsClient(query["client_id"].ToString()))
        {
            return Results.BadRequest("Unknown client or a redirect_uri outside localhost.");
        }

        var keep = new StringBuilder();
        foreach (var name in new[] { "client_id", "redirect_uri", "state", "code_challenge" })
        {
            keep.Append(CultureInfo.InvariantCulture, $"<input type=\"hidden\" name=\"{name}\" value=\"{WebUtility.HtmlEncode(query[name].ToString())}\">");
        }

        var nonce = Convert.ToBase64String(RandomNumberGenerator.GetBytes(16));
        var buttons = new StringBuilder();
        // The operator pool has only the team in it: its sign-in offers the demo operator, the apps' offer everyone else.
        var operatorSignIn = query["client_id"].ToString() == OperatorWebClientId;
        foreach (var user in DemoUsers.Where(u => (u.Subject == OperatorSubject) == operatorSignIn))
        {
            buttons.Append(CultureInfo.InvariantCulture,
                $"<form method=\"get\" action=\"{RoutePrefix}/choose\">{keep}<input type=\"hidden\" name=\"user\" value=\"{user.Subject}\"><button type=\"submit\"><strong>{WebUtility.HtmlEncode(user.Label)}</strong><span>{WebUtility.HtmlEncode(user.Description)}</span><small dir=\"ltr\">{user.Email}</small></button></form>");
        }

        var html = $$"""
            <!DOCTYPE html>
            <html lang="he" dir="rtl">
            <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <title>התחברות מקומית | ProMarket</title>
            <style nonce="{{nonce}}">
              body { font-family: system-ui, sans-serif; background: #f4f2fb; color: #1d1b4c; margin: 0; padding: 24px 16px; }
              main { max-width: 480px; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
              h1 { font-size: 22px; margin: 0; }
              .note { background: #fff6cc; border-radius: 12px; padding: 10px 14px; font-size: 14px; }
              form { margin: 0; }
              button { width: 100%; text-align: start; background: #fff; border: 1px solid #d9d6ee; border-radius: 16px; padding: 14px 16px; display: flex; flex-direction: column; gap: 4px; font: inherit; color: inherit; cursor: pointer; }
              button:hover, button:focus-visible { border-color: #1d1b4c; }
              button span { font-size: 14px; color: #55527a; }
              button small { font-size: 12px; color: #77749a; text-align: start; }
              .email { display: flex; gap: 8px; }
              .email input[type=email] { flex: 1; min-width: 0; padding: 12px; border-radius: 12px; border: 1px solid #d9d6ee; font: inherit; }
              .email button { width: auto; padding: 12px 16px; background: #1d1b4c; color: #fff; }
              .error { color: #b3261e; }
            </style>
            </head>
            <body>
            <main>
              <h1>התחברות מקומית</h1>
              <p class="note">סביבת פיתוח מקומית בלבד: אין סיסמה ואין Cognito. בחרו משתמש לדוגמה (דמויות בדויות) או הקלידו כל כתובת אימייל.</p>
              {{(error is null ? "" : $"<p class=\"error\" role=\"alert\">{WebUtility.HtmlEncode(error)}</p>")}}
              {{buttons}}
              <form method="get" action="{{RoutePrefix}}/choose" class="email">{{keep}}
                <input type="email" name="email" required placeholder="אימייל אחר, למשל new.user@example.com" dir="ltr" aria-label="אימייל">
                <button type="submit">התחברות</button>
              </form>
            </main>
            </body>
            </html>
            """;
        // The page's own style block (by nonce) and nothing else; it is never framed (SEC-2).
        context.Response.Headers.ContentSecurityPolicy = $"default-src 'none'; style-src 'nonce-{nonce}'; frame-ancestors 'none'; base-uri 'none'";
        return Results.Content(html, "text/html; charset=utf-8");
    }

    private sealed record PendingCode(string Subject, string Email, string ClientId, string RedirectUri, string Challenge, DateTimeOffset ExpiresAt);
}

/// <summary>Signs the local access and refresh tokens; the RSA key is kept in a file outside the repository so a restart keeps the developer signed in.</summary>
public sealed class LocalTokenIssuer : IDisposable
{
    private static readonly TimeSpan AccessLifetime = TimeSpan.FromHours(1);
    private static readonly TimeSpan RefreshLifetime = TimeSpan.FromDays(30);
    private readonly RSA rsa;

    public LocalTokenIssuer(string? keyFile)
    {
        rsa = LoadOrCreate(keyFile);
        Key = new RsaSecurityKey(rsa) { KeyId = "local-sign-in" };
    }

    public RsaSecurityKey Key { get; }

    public static string DefaultKeyFile() =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData, Environment.SpecialFolderOption.Create), "promarket", "local-sign-in-key.pem");

    /// <summary>A Cognito-shaped token response (`access_token`, `refresh_token`, `expires_in`, `token_type`).</summary>
    public Dictionary<string, object> Issue(string subject, string email, string clientId, DateTimeOffset authTime, bool includeRefresh)
    {
        var now = DateTimeOffset.UtcNow;
        var response = new Dictionary<string, object>(StringComparer.Ordinal)
        {
            ["access_token"] = Token(subject, email, clientId, "access", authTime, now, AccessLifetime),
            ["expires_in"] = (int)AccessLifetime.TotalSeconds,
            ["token_type"] = "Bearer"
        };
        if (includeRefresh)
        {
            response["refresh_token"] = Token(subject, email, clientId, "refresh", authTime, now, RefreshLifetime);
        }

        return response;
    }

    public async Task<Dictionary<string, object>?> RefreshAsync(string refreshToken, string clientId)
    {
        var result = await new JsonWebTokenHandler().ValidateTokenAsync(refreshToken, new TokenValidationParameters
        {
            ValidIssuer = LocalSignIn.Issuer,
            ValidateAudience = false,
            IssuerSigningKey = Key,
            ValidAlgorithms = [SecurityAlgorithms.RsaSha256],
            ClockSkew = TimeSpan.FromMinutes(1)
        });
        if (!result.IsValid
            || Claim(result, "token_use") != "refresh"
            || Claim(result, "client_id") != clientId
            || Claim(result, "sub") is not { } subject
            || Claim(result, "username") is not { } email)
        {
            return null;
        }

        var authTime = long.TryParse(Claim(result, "auth_time"), NumberStyles.Integer, CultureInfo.InvariantCulture, out var seconds)
            ? DateTimeOffset.FromUnixTimeSeconds(seconds)
            : DateTimeOffset.UtcNow;
        return Issue(subject, email, clientId, authTime, includeRefresh: false);
    }

    public void Dispose() => rsa.Dispose();

    private static string? Claim(TokenValidationResult result, string name) =>
        result.Claims.TryGetValue(name, out var value) ? Convert.ToString(value, CultureInfo.InvariantCulture) : null;

    private string Token(string subject, string email, string clientId, string use, DateTimeOffset authTime, DateTimeOffset now, TimeSpan lifetime) =>
        new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = LocalSignIn.Issuer,
            Subject = new ClaimsIdentity(
            [
                new Claim("sub", subject),
                new Claim("username", email),
                new Claim("token_use", use),
                new Claim("client_id", clientId),
                new Claim("scope", "openid email profile"),
                new Claim("jti", Guid.NewGuid().ToString("N")),
                new Claim("auth_time", authTime.ToUnixTimeSeconds().ToString(CultureInfo.InvariantCulture), ClaimValueTypes.Integer64)
            ]),
            NotBefore = now.UtcDateTime.AddSeconds(-5),
            IssuedAt = now.UtcDateTime,
            Expires = now.UtcDateTime.Add(lifetime),
            SigningCredentials = new SigningCredentials(Key, SecurityAlgorithms.RsaSha256)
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
            // Unreadable or unwritable: a key for this process only (a restart signs the developer out).
        }

        return rsa;
    }
}

/// <summary>Local sign-in has no Cognito: the email is the token's `username`, always verified.</summary>
public sealed class LocalUserReader : ICognitoUserReader
{
    public Task<CognitoUser> GetAsync(string issuer, string username, CancellationToken cancellationToken) =>
        Task.FromResult(new CognitoUser(username, EmailVerified: true));
}

/// <summary>Local sign-in has no Cognito user to delete.</summary>
public sealed class LocalUserDeleter : ICognitoUserDeleter
{
    public Task DeleteAsync(string issuer, string username, CancellationToken cancellationToken) => Task.CompletedTask;
}
