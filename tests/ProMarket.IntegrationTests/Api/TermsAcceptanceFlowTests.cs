using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;
using Microsoft.IdentityModel.Tokens;
using ProMarket.Api.DependencyInjection;
using ProMarket.IntegrationTests.DatabaseMigrator;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Identity.Application;
using ProMarket.Platform.Modules.Privacy.Application;
using Xunit;

namespace ProMarket.IntegrationTests.Api;

/// <summary>
/// Acceptance of the terms of use and the privacy policy (task LEGAL-1) through the real API host and a migrated
/// PostgreSQL 18: a new account has not accepted, the accepted version is stored with its hash, app and reason and
/// audited, a newer version asks again, the accounts do not see each other's rows, the export lists them and an
/// erased account's rows stay without the account.
/// </summary>
public sealed class TermsAcceptanceFlowTests(PostgresFixture postgres) : IClassFixture<PostgresFixture>, IDisposable
{
    private const string CustomerIssuer = "https://cognito-idp.eu-central-1.amazonaws.com/eu-central-1_Customers";

    private readonly RSA rsa = RSA.Create(2048);

    public void Dispose() => rsa.Dispose();

    [Fact]
    public async Task ANewAccountAccepts_TheVersionIsStoredOnce_AndAnotherAccountIsStillAsked()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var current = TermsVersion.Current;
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Token("noa"));
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Token("dana"));

        var before = await SendAsync(client, HttpMethod.Get, "/api/v1/me/terms", Token("noa"));
        before.GetProperty("version").GetString().Should().Be(current.Version);
        before.GetProperty("contentHash").GetString().Should().Be(current.ContentHash);
        before.GetProperty("accepted").GetBoolean().Should().BeFalse();
        before.GetProperty("acceptedVersion").ValueKind.Should().Be(JsonValueKind.Null);

        await ProblemAsync(client, HttpMethod.Post, "/api/v1/me/terms/accept", Token("noa"), new { version = "1999-old", app = "client_web" }, HttpStatusCode.Conflict, "terms.version_outdated");
        await ProblemAsync(client, HttpMethod.Post, "/api/v1/me/terms/accept", Token("noa"), new { app = "client_web" }, HttpStatusCode.BadRequest, "terms.version_required");
        await ProblemAsync(client, HttpMethod.Post, "/api/v1/me/terms/accept", Token("noa"), new { version = current.Version, app = "phone" }, HttpStatusCode.BadRequest, "terms.app_invalid");
        (await db.AsMasterAsync("SELECT count(*) FROM identity.terms_acceptances")).Should().Be(0L);

        var accepted = await SendAsync(client, HttpMethod.Post, "/api/v1/me/terms/accept", Token("noa"), new { version = current.Version, app = "client_web" });
        accepted.GetProperty("accepted").GetBoolean().Should().BeTrue();
        accepted.GetProperty("acceptedVersion").GetString().Should().Be(current.Version);
        await SendAsync(client, HttpMethod.Post, "/api/v1/me/terms/accept", Token("noa"), new { version = current.Version, app = "console" });

        // One row, from the first app, with the hash of the text shown; one audit event; no IP or device column exists.
        (await db.AsMasterAsync("SELECT count(*) FROM identity.terms_acceptances")).Should().Be(1L);
        (await db.AsMasterAsync("SELECT version || '|' || content_hash || '|' || app || '|' || reason FROM identity.terms_acceptances"))
            .Should().Be($"{current.Version}|{current.ContentHash}|client_web|sign_up");
        (await db.AsMasterAsync("SELECT count(*) FROM audit.audit_events WHERE action = 'terms.accepted'")).Should().Be(1L);

        // Row-level security: the other account sees its own state, not noa's.
        (await SendAsync(client, HttpMethod.Get, "/api/v1/me/terms", Token("dana"))).GetProperty("accepted").GetBoolean().Should().BeFalse();
        (await SendAsync(client, HttpMethod.Get, "/api/v1/me/terms", Token("noa"))).GetProperty("accepted").GetBoolean().Should().BeTrue();

        // The customer's export lists the acceptance.
        var export = await SendAsync(client, HttpMethod.Get, "/api/v1/me/export", Token("noa"));
        var rows = export.GetProperty("termsAcceptances");
        rows.GetArrayLength().Should().Be(1);
        rows[0].GetProperty("version").GetString().Should().Be(current.Version);
        rows[0].GetProperty("app").GetString().Should().Be("client_web");
        export.GetRawText().Should().NotContain("ipAddress");
    }

    [Fact]
    public async Task ANewerVersionAsksAgain_AndErasureKeepsTheRowsWithoutTheAccount()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var current = TermsVersion.Current;
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Token("noa"));
        await db.AsMasterAsync(
            "INSERT INTO identity.terms_acceptances (id, user_account_id, version, content_hash, app, reason, accepted_at) SELECT $1, id, '2020-01-01-old', $2, 'console', 'sign_up', now() - interval '30 days' FROM identity.user_accounts WHERE email = 'noa@example.com'",
            Guid.CreateVersion7(),
            new string('a', 64));

        var asked = await SendAsync(client, HttpMethod.Get, "/api/v1/me/terms", Token("noa"));
        asked.GetProperty("accepted").GetBoolean().Should().BeFalse();
        asked.GetProperty("acceptedVersion").GetString().Should().Be("2020-01-01-old");

        await SendAsync(client, HttpMethod.Post, "/api/v1/me/terms/accept", Token("noa"), new { version = current.Version, app = "client_web" });
        (await db.AsMasterAsync("SELECT string_agg(version || ':' || reason, '|' ORDER BY accepted_at) FROM identity.terms_acceptances"))
            .Should().Be($"2020-01-01-old:sign_up|{current.Version}:new_version");

        await SendAsync(client, HttpMethod.Delete, "/api/v1/me", Token("noa"), new { confirmEmail = "noa@example.com" }, HttpStatusCode.NoContent);
        (await db.AsMasterAsync("SELECT count(*) || '|' || count(user_account_id) FROM identity.terms_acceptances")).Should().Be("2|0");
    }

    private static async Task ProblemAsync(HttpClient client, HttpMethod method, string path, string token, object? body, HttpStatusCode status, string code)
    {
        var response = await RawAsync(client, method, path, token, body);
        var text = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(status, text);
        JsonSerializer.Deserialize<JsonElement>(text).GetProperty("code").GetString().Should().Be(code);
    }

    private WebApplicationFactory<Program> Factory(MigratedDatabase db)
    {
        var key = new RsaSecurityKey(rsa) { KeyId = "test-key" };
        return new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseSetting("DATABASE_APP_CONNECTION_STRING", db.ConnectionString(DatabaseRole.Application));
            builder.UseSetting("DATABASE_PLATFORM_CONNECTION_STRING", db.ConnectionString(DatabaseRole.Platform));
            builder.UseSetting("COGNITO_CLIENT_IDS", "customer-client");
            builder.UseSetting("COGNITO_OPERATOR_CLIENT_IDS", "operator-client");
            builder.ConfigureTestServices(services =>
            {
                services.PostConfigure<CognitoOptions>(CognitoAuthentication.CustomerScheme, o => o.Issuer = CustomerIssuer);
                services.PostConfigure<JwtBearerOptions>(CognitoAuthentication.CustomerScheme, o =>
                {
                    o.Authority = null;
                    o.Configuration = new OpenIdConnectConfiguration { Issuer = CustomerIssuer };
                    o.Configuration.SigningKeys.Add(key);
                    o.TokenValidationParameters.ValidIssuer = CustomerIssuer;
                    o.TokenValidationParameters.IssuerSigningKey = key;
                });
                services.AddSingleton<ICognitoUserReader, FakeCognito>();
                services.AddSingleton<ICognitoUserDeleter, NoCognitoDeleter>();
            });
        });
    }

    /// <summary>A customer-pool access token; <paramref name="recent"/> signs in a minute ago (step-up), otherwise an hour ago.</summary>
    private string Token(string subject, bool recent = true)
    {
        var now = DateTime.UtcNow;
        return new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = CustomerIssuer,
            Subject = new ClaimsIdentity(
            [
                new Claim("sub", subject), new Claim("username", subject), new Claim("token_use", "access"),
                new Claim("client_id", "customer-client"),
                new Claim("auth_time", new DateTimeOffset(now.AddMinutes(recent ? -1 : -60)).ToUnixTimeSeconds().ToString(CultureInfo.InvariantCulture))
            ]),
            NotBefore = now.AddMinutes(-1),
            IssuedAt = now.AddMinutes(-1),
            Expires = now.AddMinutes(10),
            SigningCredentials = new SigningCredentials(new RsaSecurityKey(rsa) { KeyId = "test-key" }, SecurityAlgorithms.RsaSha256)
        });
    }

    private static async Task<HttpResponseMessage> RawAsync(HttpClient client, HttpMethod method, string path, string? token, object? body = null)
    {
        using var request = new HttpRequestMessage(method, path);
        if (token is not null)
        {
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }

        if (body is not null)
        {
            request.Content = JsonContent.Create(body, body.GetType());
        }

        return await client.SendAsync(request);
    }

    private static async Task<JsonElement> SendAsync(HttpClient client, HttpMethod method, string path, string token, object? body = null, HttpStatusCode expected = HttpStatusCode.OK)
    {
        var response = await RawAsync(client, method, path, token, body);
        var text = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(expected, $"{method} {path} answered {text}");
        return text.Length == 0 ? default : JsonSerializer.Deserialize<JsonElement>(text);
    }

    private sealed class FakeCognito : ICognitoUserReader
    {
        public Task<CognitoUser> GetAsync(string issuer, string username, CancellationToken cancellationToken) =>
            Task.FromResult(new CognitoUser($"{username}@example.com", true));
    }

    private sealed class NoCognitoDeleter : ICognitoUserDeleter
    {
        public Task DeleteAsync(string issuer, string username, CancellationToken cancellationToken) => Task.CompletedTask;
    }
}
