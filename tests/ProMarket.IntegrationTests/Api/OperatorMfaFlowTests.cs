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
using ProMarket.Platform.BuildingBlocks.Security;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Identity.Infrastructure;
using ProMarket.Platform.Modules.Organizations.Application;
using ProMarket.Platform.Modules.Organizations.Infrastructure;
using Xunit;

namespace ProMarket.IntegrationTests.Api;

/// <summary>
/// The operator's second factor and access log through the real API host and a migrated PostgreSQL 18 (SEC-3): nothing
/// answers before an authenticator app is set up and a code entered, a change needs a code from the last ten minutes, a
/// code and a recovery code work once, five wrong codes lock the factor, and the access log keeps route names and ids
/// only. Fictional people only.
/// </summary>
public sealed class OperatorMfaFlowTests(PostgresFixture postgres) : IClassFixture<PostgresFixture>, IDisposable
{
    private const string OperatorIssuer = "https://cognito-idp.eu-central-1.amazonaws.com/eu-central-1_Operators";
    private const string CustomerIssuer = "https://cognito-idp.eu-central-1.amazonaws.com/eu-central-1_Customers";

    private readonly RSA rsa = RSA.Create(2048);

    public void Dispose() => rsa.Dispose();

    [Fact]
    public async Task AnOperator_EnrolsAnAuthenticatorApp_ThenWorks_AndAChangeNeedsAFreshCode()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var operatorId = await RegisterOperatorAsync(db, "kris");
        var studio = await StudioAsync(db);
        var signIn = Operator("kris", AuthTime(-5));

        // Nothing answers before the app is set up, and the console never sees an unverified operator.
        (await ProblemCodeAsync(client, HttpMethod.Get, "/api/v1/platform/stats", signIn)).Should().Be("operator.mfa_enrollment_required");
        var status = await SendAsync(client, HttpMethod.Get, "/api/v1/platform/mfa", signIn);
        status.GetProperty("required").GetBoolean().Should().BeTrue();
        status.GetProperty("enrolled").GetBoolean().Should().BeFalse();

        var enrollment = await SendAsync(client, HttpMethod.Post, "/api/v1/platform/mfa/enrollment", signIn);
        var secret = FromBase32(enrollment.GetProperty("secret").GetString()!);
        enrollment.GetProperty("provisioningUri").GetString().Should().StartWith("otpauth://totp/ProMarket:kris%40example.com?secret=");
        (await db.AsMasterAsync("SELECT secret_cipher FROM platform_admin.operator_mfa WHERE operator_id = $1", operatorId)).As<byte[]>()
            .AsSpan().IndexOf(secret).Should().Be(-1, "the secret is encrypted at rest");

        // Still not enrolled until the first code is confirmed.
        (await ProblemCodeAsync(client, HttpMethod.Get, "/api/v1/platform/stats", signIn)).Should().Be("operator.mfa_enrollment_required");
        (await ProblemCodeAsync(client, HttpMethod.Post, "/api/v1/platform/mfa/enrollment/confirm", signIn, new { code = "000000" })).Should().Be("operator.mfa_code_invalid");
        var codes = (await SendAsync(client, HttpMethod.Post, "/api/v1/platform/mfa/enrollment/confirm", signIn, new { code = Totp.Code(secret, DateTimeOffset.UtcNow) }))
            .GetProperty("codes").EnumerateArray().Select(c => c.GetString()!).ToList();
        codes.Should().HaveCount(10).And.OnlyHaveUniqueItems();
        codes.Should().OnlyContain(c => c.Length == 11 && c[5] == '-');
        (await db.AsMasterAsync("SELECT count(*) FROM platform_admin.operator_recovery_codes WHERE operator_id = $1 AND code_hash = ANY ($2)", operatorId, codes.Select(c => SecretToken.Hash(c.Replace("-", string.Empty, StringComparison.Ordinal))).ToArray()))
            .Should().Be(10L, "only hashes are stored");

        // The enrolling sign-in is verified and fresh: reads and changes work.
        (await SendAsync(client, HttpMethod.Get, "/api/v1/platform/stats", signIn)).GetProperty("activeOrganizations").GetInt32().Should().BeGreaterThanOrEqualTo(0);
        await SendAsync(client, HttpMethod.Post, $"/api/v1/platform/organizations/{studio}/suspend", signIn, new { reason = "a reason of enough length" });

        // Ten minutes later a change asks for a fresh code, and reads still work.
        await db.AsMasterAsync("UPDATE platform_admin.operator_mfa_sessions SET verified_at = now() - interval '11 minutes' WHERE operator_id = $1", operatorId);
        await SendAsync(client, HttpMethod.Get, "/api/v1/platform/stats", signIn);
        (await ProblemCodeAsync(client, HttpMethod.Post, $"/api/v1/platform/organizations/{studio}/reactivate", signIn, new { reason = "a reason of enough length" })).Should().Be("operator.mfa_step_up_required");

        // The code just used cannot be replayed; the next 30-second code works.
        (await ProblemCodeAsync(client, HttpMethod.Post, "/api/v1/platform/mfa/verify", signIn, new { code = Totp.Code(secret, DateTimeOffset.UtcNow) })).Should().Be("operator.mfa_code_invalid");
        var refreshed = await SendAsync(client, HttpMethod.Post, "/api/v1/platform/mfa/verify", signIn, new { code = Totp.Code(secret, DateTimeOffset.UtcNow.AddSeconds(30)) });
        refreshed.GetProperty("stepUpActive").GetBoolean().Should().BeTrue();
        await SendAsync(client, HttpMethod.Post, $"/api/v1/platform/organizations/{studio}/reactivate", signIn, new { reason = "a reason of enough length" });
    }

    [Fact]
    public async Task ANewSignIn_NeedsACode_ARecoveryCodeWorksOnce_AndAnotherOperatorIsNotCovered()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        await RegisterOperatorAsync(db, "kris");
        await RegisterOperatorAsync(db, "dana");
        var first = AuthTime(-20);
        var (_, codes) = await EnrolAsync(client, "kris", first);

        // A second sign-in (a later auth_time) has not passed the second factor.
        var second = AuthTime(-2);
        (await ProblemCodeAsync(client, HttpMethod.Get, "/api/v1/platform/stats", Operator("kris", second))).Should().Be("operator.mfa_required");
        (await ProblemCodeAsync(client, HttpMethod.Post, "/api/v1/platform/mfa/verify", Operator("kris", second), new { code = "ZZZZZ-ZZZZZ" })).Should().Be("operator.mfa_code_invalid");
        var state = await SendAsync(client, HttpMethod.Post, "/api/v1/platform/mfa/verify", Operator("kris", second), new { code = codes[0].ToLowerInvariant() });
        state.GetProperty("verified").GetBoolean().Should().BeTrue();
        state.GetProperty("recoveryCodesLeft").GetInt32().Should().Be(9);
        await SendAsync(client, HttpMethod.Get, "/api/v1/platform/stats", Operator("kris", second));

        // The same recovery code does not work on a third sign-in.
        var third = AuthTime(-1);
        (await ProblemCodeAsync(client, HttpMethod.Post, "/api/v1/platform/mfa/verify", Operator("kris", third), new { code = codes[0] })).Should().Be("operator.mfa_code_invalid");

        // Kris's verified sign-in says nothing about Dana: same auth_time, other operator.
        (await ProblemCodeAsync(client, HttpMethod.Get, "/api/v1/platform/stats", Operator("dana", first))).Should().Be("operator.mfa_enrollment_required");
        (await ProblemCodeAsync(client, HttpMethod.Post, "/api/v1/platform/mfa/verify", Operator("dana", first), new { code = codes[1] })).Should().Be("operator.mfa_not_enrolled");

        // A token with no auth_time can never be verified.
        (await ProblemCodeAsync(client, HttpMethod.Get, "/api/v1/platform/stats", Operator("kris", null))).Should().Be("operator.mfa_required");
        (await ProblemCodeAsync(client, HttpMethod.Post, "/api/v1/platform/mfa/verify", Operator("kris", null), new { code = codes[2] })).Should().Be("operator.mfa_session_unknown");
    }

    [Fact]
    public async Task FiveWrongCodes_LockTheFactor_AndTheNextRightCodeIsRefusedUntilItEnds()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var operatorId = await RegisterOperatorAsync(db, "kris");
        var (secret, _) = await EnrolAsync(client, "kris", AuthTime(-30));
        var signIn = Operator("kris", AuthTime(-1));

        for (var i = 0; i < 5; i++)
        {
            (await ProblemCodeAsync(client, HttpMethod.Post, "/api/v1/platform/mfa/verify", signIn, new { code = "111111" })).Should().Be("operator.mfa_code_invalid");
        }

        var locked = await RawAsync(client, HttpMethod.Post, "/api/v1/platform/mfa/verify", signIn, new { code = Totp.Code(secret, DateTimeOffset.UtcNow.AddSeconds(30)) });
        locked.StatusCode.Should().Be(HttpStatusCode.TooManyRequests);

        await db.AsMasterAsync("UPDATE platform_admin.operator_mfa SET locked_until = now() - interval '1 minute' WHERE operator_id = $1", operatorId);
        (await SendAsync(client, HttpMethod.Post, "/api/v1/platform/mfa/verify", signIn, new { code = Totp.Code(secret, DateTimeOffset.UtcNow.AddSeconds(30)) }))
            .GetProperty("verified").GetBoolean().Should().BeTrue();
        (await db.AsMasterAsync("SELECT count(*) FROM audit.audit_events WHERE actor_type = 'operator' AND action = 'operator.mfa.verify_failed'")).Should().Be(5L);
    }

    [Fact]
    public async Task MovingToANewPhone_NeedsAFreshCode_AndTheOldFactorWorksUntilTheNewOneIsConfirmed()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var operatorId = await RegisterOperatorAsync(db, "kris");
        var (oldSecret, _) = await EnrolAsync(client, "kris", AuthTime(-30));
        var authTime = AuthTime(-1);
        var signIn = Operator("kris", authTime);
        await SendAsync(client, HttpMethod.Post, "/api/v1/platform/mfa/verify", signIn, new { code = Totp.Code(oldSecret, DateTimeOffset.UtcNow.AddSeconds(30)) });

        await db.AsMasterAsync("UPDATE platform_admin.operator_mfa_sessions SET verified_at = now() - interval '11 minutes' WHERE operator_id = $1", operatorId);
        (await ProblemCodeAsync(client, HttpMethod.Post, "/api/v1/platform/mfa/enrollment", signIn)).Should().Be("operator.mfa_step_up_required");
        (await ProblemCodeAsync(client, HttpMethod.Post, "/api/v1/platform/mfa/recovery-codes", signIn)).Should().Be("operator.mfa_step_up_required");
        await db.AsMasterAsync("UPDATE platform_admin.operator_mfa SET last_used_step = -1 WHERE operator_id = $1", operatorId);
        await SendAsync(client, HttpMethod.Post, "/api/v1/platform/mfa/verify", signIn, new { code = Totp.Code(oldSecret, DateTimeOffset.UtcNow) });

        var next = await SendAsync(client, HttpMethod.Post, "/api/v1/platform/mfa/enrollment", signIn);
        var newSecret = FromBase32(next.GetProperty("secret").GetString()!);
        var fresh = (await SendAsync(client, HttpMethod.Post, "/api/v1/platform/mfa/recovery-codes", signIn)).GetProperty("codes").GetArrayLength();
        fresh.Should().Be(10);

        // Until the new app proves itself, a sign-in is still checked against the old secret.
        var other = Operator("kris", authTime + 1);
        (await ProblemCodeAsync(client, HttpMethod.Post, "/api/v1/platform/mfa/verify", other, new { code = Totp.Code(newSecret, DateTimeOffset.UtcNow) })).Should().Be("operator.mfa_code_invalid");
        await SendAsync(client, HttpMethod.Post, "/api/v1/platform/mfa/enrollment/confirm", signIn, new { code = Totp.Code(newSecret, DateTimeOffset.UtcNow) });
        await db.AsMasterAsync("UPDATE platform_admin.operator_mfa SET last_used_step = -1 WHERE operator_id = $1", operatorId);
        var again = Operator("kris", authTime + 2);
        (await ProblemCodeAsync(client, HttpMethod.Post, "/api/v1/platform/mfa/verify", again, new { code = Totp.Code(oldSecret, DateTimeOffset.UtcNow) })).Should().Be("operator.mfa_code_invalid");
        await SendAsync(client, HttpMethod.Post, "/api/v1/platform/mfa/verify", again, new { code = Totp.Code(newSecret, DateTimeOffset.UtcNow) });
    }

    [Fact]
    public async Task TheAccessLog_KeepsRouteNamesAndIds_NeverBodiesQueriesOrPhones()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var operatorId = await RegisterOperatorAsync(db, "kris");
        var studio = await StudioAsync(db);
        var authTime = AuthTime(-3);
        var (secret, _) = await EnrolAsync(client, "kris", authTime);
        var signIn = Operator("kris", authTime);

        await SendAsync(client, HttpMethod.Get, $"/api/v1/platform/organizations/{studio}?phone=0501234567&note=private-text", signIn);
        await SendAsync(client, HttpMethod.Post, $"/api/v1/platform/organizations/{studio}/suspend", signIn, new { reason = "message text that must not be logged" });
        await ProblemCodeAsync(client, HttpMethod.Get, "/api/v1/platform/stats", Operator("kris", AuthTime(-1)));

        var page = await SendAsync(client, HttpMethod.Get, $"/api/v1/platform/access-log?targetId={studio}", signIn);
        var entries = page.GetProperty("items").EnumerateArray().ToList();
        entries.Select(e => e.GetProperty("action").GetString()).Should().Contain(["platformGetOrganization", "platformSuspendOrganization"]);
        entries.Should().OnlyContain(e => e.GetProperty("targetId").GetGuid() == studio && e.GetProperty("operatorEmail").GetString() == "kris@example.com");
        entries.Single(e => e.GetProperty("action").GetString() == "platformGetOrganization").GetProperty("route").GetString().Should().EndWith("/organizations/{organizationId:guid}");

        var everything = await SendAsync(client, HttpMethod.Get, "/api/v1/platform/access-log", signIn);
        everything.GetProperty("items").EnumerateArray().Select(e => e.GetProperty("outcome").GetString()).Should().Contain("mfa_required");

        var stored = string.Join("|", await RowsAsync(db, "SELECT concat_ws(',', action, method, route, target_type, target_id, outcome, correlation_id) FROM platform_admin.operator_access_log"));
        stored.Should().NotContain("0501234567").And.NotContain("private-text").And.NotContain("must not be logged").And.NotContain("?");
        (await db.AsMasterAsync("SELECT count(*) FROM platform_admin.operator_access_log WHERE operator_id = $1", operatorId)).Should().BeOfType<long>().Which.Should().BeGreaterThan(5);
        _ = secret;
    }

    [Fact]
    public async Task TheLog_CannotBeChanged_ByTheApplicationRole()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        await using var platform = await Npgsql.NpgsqlDataSource.Create(db.ConnectionString(DatabaseRole.Platform)).OpenConnectionAsync();
        await using var insert = new Npgsql.NpgsqlCommand(
            "INSERT INTO platform_admin.operator_access_log (id, occurred_at, operator_id, action, method, route, outcome, correlation_id) VALUES (gen_random_uuid(), now(), gen_random_uuid(), 'x', 'GET', '/x', 'allowed', 'c')", platform);
        (await insert.ExecuteNonQueryAsync()).Should().Be(1);
        foreach (var statement in new[] { "UPDATE platform_admin.operator_access_log SET action = 'y'", "DELETE FROM platform_admin.operator_access_log", "TRUNCATE platform_admin.operator_access_log" })
        {
            await using var command = new Npgsql.NpgsqlCommand(statement, platform);
            (await FluentActions.Awaiting(() => command.ExecuteNonQueryAsync()).Should().ThrowAsync<Npgsql.PostgresException>()).Which.SqlState.Should().Be("42501");
        }

        await using var app = await Npgsql.NpgsqlDataSource.Create(db.ConnectionString(DatabaseRole.Application)).OpenConnectionAsync();
        await using var read = new Npgsql.NpgsqlCommand("SELECT count(*) FROM platform_admin.operator_access_log", app);
        (await FluentActions.Awaiting(() => read.ExecuteScalarAsync()).Should().ThrowAsync<Npgsql.PostgresException>()).Which.SqlState.Should().Be("42501");
    }

    [Fact]
    public async Task ACustomerToken_NeverReachesTheOperatorRoutes()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var response = await RawAsync(client, HttpMethod.Get, "/api/v1/platform/mfa", Customer("kris"));
        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    private async Task<(byte[] Secret, List<string> Codes)> EnrolAsync(HttpClient client, string subject, long authTime)
    {
        var signIn = Operator(subject, authTime);
        var enrollment = await SendAsync(client, HttpMethod.Post, "/api/v1/platform/mfa/enrollment", signIn);
        var secret = FromBase32(enrollment.GetProperty("secret").GetString()!);
        var codes = (await SendAsync(client, HttpMethod.Post, "/api/v1/platform/mfa/enrollment/confirm", signIn, new { code = Totp.Code(secret, DateTimeOffset.UtcNow) }))
            .GetProperty("codes").EnumerateArray().Select(c => c.GetString()!).ToList();
        return (secret, codes);
    }

    private static async Task<List<string>> RowsAsync(MigratedDatabase db, string sql)
    {
        var rows = new List<string>();
        await using var connection = await Npgsql.NpgsqlDataSource.Create(db.ConnectionString(DatabaseRole.Platform)).OpenConnectionAsync();
        await using var command = new Npgsql.NpgsqlCommand(sql, connection);
        await using var reader = await command.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
            rows.Add(reader.GetString(0));
        }

        return rows;
    }

    private static async Task<Guid> RegisterOperatorAsync(MigratedDatabase db, string subject)
    {
        var id = Guid.CreateVersion7();
        await db.AsMasterAsync(
            "INSERT INTO platform_admin.operators (id, email, issuer, subject, status, created_at, updated_at) VALUES ($1, $2, $3, $4, 'active', now(), now())",
            id,
            $"{subject}@example.com",
            OperatorIssuer,
            subject);
        return id;
    }

    /// <summary>A studio the operator can look at: one business with an owner.</summary>
    private static async Task<Guid> StudioAsync(MigratedDatabase db)
    {
        var owner = Guid.CreateVersion7();
        await db.AsMasterAsync(
            "INSERT INTO identity.user_accounts (id, status, email, email_verified, display_name, identity_synced_at, created_at, updated_at) VALUES ($1, 'active', $2, true, 'Owner', now(), now(), now())",
            owner,
            $"owner-{owner:N}@example.com");
        var slug = $"studio-{owner:N}"[..24];
        return (await new OrganizationService(db).CreateAsync(new AccountSnapshot(owner, AccountStatus.Active, true), new NewOrganization(slug, slug, null, null), "c", CancellationToken.None)).Id;
    }

    private static long AuthTime(int minutesFromNow) => DateTimeOffset.UtcNow.AddMinutes(minutesFromNow).ToUnixTimeSeconds();

    private static byte[] FromBase32(string text)
    {
        const string alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
        var bytes = new List<byte>();
        var buffer = 0;
        var bits = 0;
        foreach (var c in text)
        {
            buffer = (buffer << 5) | alphabet.IndexOf(c, StringComparison.Ordinal);
            bits += 5;
            if (bits >= 8)
            {
                bytes.Add((byte)((buffer >> (bits - 8)) & 0xFF));
                bits -= 8;
            }
        }

        return [.. bytes];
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
            builder.UseSetting("VERIFICATION_DATA_KEY_V1", Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)));
            builder.ConfigureTestServices(services =>
            {
                foreach (var (scheme, issuer) in new[] { (CognitoAuthentication.CustomerScheme, CustomerIssuer), (CognitoAuthentication.OperatorScheme, OperatorIssuer) })
                {
                    services.PostConfigure<CognitoOptions>(scheme, o => o.Issuer = issuer);
                    services.PostConfigure<JwtBearerOptions>(scheme, o =>
                    {
                        o.Authority = null;
                        o.Configuration = new OpenIdConnectConfiguration { Issuer = issuer };
                        o.Configuration.SigningKeys.Add(key);
                        o.TokenValidationParameters.ValidIssuer = issuer;
                        o.TokenValidationParameters.IssuerSigningKey = key;
                    });
                }
            });
        });
    }

    private string Customer(string subject) => Token(CustomerIssuer, "customer-client", subject, null);

    private string Operator(string subject, long? authTime) => Token(OperatorIssuer, "operator-client", subject, authTime);

    private string Token(string issuer, string clientId, string subject, long? authTime)
    {
        var now = DateTime.UtcNow;
        var claims = new List<Claim> { new("sub", subject), new("username", subject), new("token_use", "access"), new("client_id", clientId) };
        if (authTime is { } seconds)
        {
            claims.Add(new Claim("auth_time", seconds.ToString(CultureInfo.InvariantCulture)));
        }

        return new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = issuer,
            Subject = new ClaimsIdentity(claims),
            NotBefore = now.AddMinutes(-1),
            IssuedAt = now.AddMinutes(-1),
            Expires = now.AddMinutes(10),
            SigningCredentials = new SigningCredentials(new RsaSecurityKey(rsa) { KeyId = "test-key" }, SecurityAlgorithms.RsaSha256)
        });
    }

    private static async Task<HttpResponseMessage> RawAsync(HttpClient client, HttpMethod method, string path, string token, object? body = null)
    {
        using var request = new HttpRequestMessage(method, path);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (body is not null)
        {
            request.Content = JsonContent.Create(body, body.GetType());
        }

        return await client.SendAsync(request);
    }

    private static async Task<JsonElement> SendAsync(HttpClient client, HttpMethod method, string path, string token, object? body = null)
    {
        var response = await RawAsync(client, method, path, token, body);
        var text = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(HttpStatusCode.OK, $"{method} {path} answered {text}");
        return JsonSerializer.Deserialize<JsonElement>(text);
    }

    private static async Task<string?> ProblemCodeAsync(HttpClient client, HttpMethod method, string path, string token, object? body = null)
    {
        var response = await RawAsync(client, method, path, token, body);
        response.IsSuccessStatusCode.Should().BeFalse($"{method} {path} should be refused");
        var text = await response.Content.ReadAsStringAsync();
        return JsonSerializer.Deserialize<JsonElement>(text).GetProperty("code").GetString();
    }
}
