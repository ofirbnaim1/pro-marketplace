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
using Xunit;

namespace ProMarket.IntegrationTests.Api;

/// <summary>
/// Feature ideas (migration 0160) through the real API host and a migrated PostgreSQL 18: a customer and a
/// professional each send an idea and see only their own, the operator lists them all with the count per status,
/// answers one, and the author sees the answer. Audit keeps no text; deleting the account deletes its ideas.
/// Fictional people only.
/// </summary>
public sealed class FeatureIdeaFlowTests(PostgresFixture postgres) : IClassFixture<PostgresFixture>, IDisposable
{
    private const string CustomerIssuer = "https://cognito-idp.eu-central-1.amazonaws.com/eu-central-1_Customers";
    private const string OperatorIssuer = "https://cognito-idp.eu-central-1.amazonaws.com/eu-central-1_Operators";
    private const string Mine = "/api/v1/me/feature-ideas";
    private const string All = "/api/v1/platform/feature-ideas";

    private readonly RSA rsa = RSA.Create(2048);

    public void Dispose() => rsa.Dispose();

    [Fact]
    public async Task Ideas_AreSentByAnyAccount_SeenOnlyByTheirAuthor_AndAnsweredByTheOperator()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        await RegisterOperatorAsync(db, "kris");
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("dana"));
        await SendAsync(client, HttpMethod.Patch, "/api/v1/me", Customer("dana"), new { displayName = "דנה כהן" });
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("yossi"));

        // 1. A customer sends an idea; the text is trimmed and it starts as `new`.
        (await SendAsync(client, HttpMethod.Get, Mine, Customer("dana"))).GetProperty("items").GetArrayLength().Should().Be(0);
        var idea = await SendAsync(
            client, HttpMethod.Post, Mine, Customer("dana"),
            new { app = "client", kind = "new", title = "  סינון לפי זמינות היום  ", details = "  לראות רק מי שפנוי היום  " },
            HttpStatusCode.Created);
        var ideaId = idea.GetProperty("id").GetGuid();
        idea.GetProperty("title").GetString().Should().Be("סינון לפי זמינות היום");
        idea.GetProperty("details").GetString().Should().Be("לראות רק מי שפנוי היום");
        idea.GetProperty("status").GetString().Should().Be("new");
        idea.GetProperty("response").ValueKind.Should().Be(JsonValueKind.Null);

        // 2. The rules: a title of 3 to 120 characters, a known app and kind; no token is 401.
        await ProblemAsync(client, HttpMethod.Post, Mine, Customer("dana"), new { app = "client", kind = "new", title = " א " }, HttpStatusCode.BadRequest, "feature_idea.title_length");
        await ProblemAsync(client, HttpMethod.Post, Mine, Customer("dana"), new { app = "web", kind = "new", title = "רעיון טוב" }, HttpStatusCode.BadRequest, "feature_idea.app_invalid");
        await ProblemAsync(client, HttpMethod.Post, Mine, Customer("dana"), new { app = "client", kind = "wish", title = "רעיון טוב" }, HttpStatusCode.BadRequest, "feature_idea.kind_invalid");
        await ProblemAsync(client, HttpMethod.Post, Mine, Customer("dana"), new { app = "client", kind = "new", title = "רעיון טוב", details = new string('x', 2001) }, HttpStatusCode.BadRequest, "feature_idea.details_too_long");
        (await RawAsync(client, HttpMethod.Post, Mine, token: null, new { app = "client", kind = "new", title = "רעיון טוב" })).StatusCode.Should().Be(HttpStatusCode.Unauthorized);

        // 3. A professional sends one from the console; each author sees only their own.
        await SendAsync(client, HttpMethod.Post, Mine, Customer("yossi"), new { app = "console", kind = "improvement", title = "תזכורת לפנייה שלא נענתה" }, HttpStatusCode.Created);
        var danas = (await SendAsync(client, HttpMethod.Get, Mine, Customer("dana"))).GetProperty("items");
        danas.GetArrayLength().Should().Be(1);
        danas[0].GetProperty("id").GetGuid().Should().Be(ideaId);
        var yossis = (await SendAsync(client, HttpMethod.Get, Mine, Customer("yossi"))).GetProperty("items");
        yossis.GetArrayLength().Should().Be(1);
        yossis[0].GetProperty("app").GetString().Should().Be("console");

        // 4. The operator's list: a customer token is refused; every idea with its author and the counts.
        (await RawAsync(client, HttpMethod.Get, All, Customer("dana"))).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        var list = await SendAsync(client, HttpMethod.Get, All, Operator("kris"));
        list.GetProperty("items").GetArrayLength().Should().Be(2);
        list.GetProperty("counts").GetProperty("new").GetInt32().Should().Be(2);
        var danaItem = list.GetProperty("items").EnumerateArray().Single(i => i.GetProperty("idea").GetProperty("id").GetGuid() == ideaId);
        danaItem.GetProperty("authorName").GetString().Should().Be("דנה כהן");
        danaItem.GetProperty("authorContact").GetString().Should().Be("dana@example.com");
        await ProblemAsync(client, HttpMethod.Get, $"{All}?status=maybe", Operator("kris"), null, HttpStatusCode.BadRequest, "feature_idea.status_invalid");

        // 5. The operator answers; the author sees the status and the answer; the filter follows.
        await ProblemAsync(client, HttpMethod.Post, $"{All}/{ideaId}", Operator("kris"), new { status = "planned", response = new string('x', 501) }, HttpStatusCode.BadRequest, "feature_idea.response_too_long");
        await ProblemAsync(client, HttpMethod.Post, $"{All}/{Guid.CreateVersion7()}", Operator("kris"), new { status = "planned" }, HttpStatusCode.NotFound, "feature_idea.not_found");
        var answered = await SendAsync(client, HttpMethod.Post, $"{All}/{ideaId}", Operator("kris"), new { status = "planned", response = "  תודה! נכנס לתכנון של החודש הבא.  " });
        answered.GetProperty("idea").GetProperty("status").GetString().Should().Be("planned");
        answered.GetProperty("idea").GetProperty("response").GetString().Should().Be("תודה! נכנס לתכנון של החודש הבא.");
        var seen = (await SendAsync(client, HttpMethod.Get, Mine, Customer("dana"))).GetProperty("items")[0];
        seen.GetProperty("status").GetString().Should().Be("planned");
        seen.GetProperty("response").GetString().Should().Be("תודה! נכנס לתכנון של החודש הבא.");
        var planned = await SendAsync(client, HttpMethod.Get, $"{All}?status=planned", Operator("kris"));
        planned.GetProperty("items").GetArrayLength().Should().Be(1);
        planned.GetProperty("counts").GetProperty("planned").GetInt32().Should().Be(1);
        planned.GetProperty("counts").GetProperty("new").GetInt32().Should().Be(1);

        // An empty answer removes it.
        var cleared = await SendAsync(client, HttpMethod.Post, $"{All}/{ideaId}", Operator("kris"), new { status = "done", response = "   " });
        cleared.GetProperty("idea").GetProperty("response").ValueKind.Should().Be(JsonValueKind.Null);

        // 6. Audit: who and what, never the text.
        (await db.AsMasterAsync("SELECT count(*) FROM audit.audit_events WHERE action = 'feature_idea.created' AND actor_type = 'user'")).Should().Be(2L);
        (await db.AsMasterAsync("SELECT count(*) FROM audit.audit_events WHERE action = 'feature_idea.updated' AND actor_type = 'operator'")).Should().Be(2L);
        (await db.AsMasterAsync("SELECT count(*) FROM audit.audit_events WHERE action LIKE 'feature_idea.%' AND (data::text LIKE '%סינון%' OR data::text LIKE '%תודה%')")).Should().Be(0L);

        // 7. Deleting the account deletes its ideas.
        await db.AsMasterAsync("DELETE FROM identity.user_accounts WHERE id = (SELECT user_account_id FROM marketplace.feature_ideas WHERE id = $1)", ideaId);
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.feature_ideas")).Should().Be(1L);
    }

    private static Task<object?> RegisterOperatorAsync(MigratedDatabase db, string subject) =>
        db.AsMasterAsync(
            "INSERT INTO platform_admin.operators (id, email, issuer, subject, status, created_at, updated_at) VALUES ($1, $2, $3, $4, 'active', now(), now())",
            Guid.CreateVersion7(),
            $"{subject}@example.com",
            OperatorIssuer,
            subject);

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

                services.AddSingleton<ICognitoUserReader, FakeCognito>();
            });
        });
    }

    private string Customer(string subject) => Token(CustomerIssuer, "customer-client", subject);

    private string Operator(string subject) => Token(OperatorIssuer, "operator-client", subject);

    private string Token(string issuer, string clientId, string subject)
    {
        var now = DateTime.UtcNow;
        return new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = issuer,
            Subject = new ClaimsIdentity([new Claim("sub", subject), new Claim("username", subject), new Claim("token_use", "access"), new Claim("client_id", clientId)]),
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

    private static async Task<JsonElement> SendAsync(HttpClient client, HttpMethod method, string path, string? token, object? body = null, HttpStatusCode expected = HttpStatusCode.OK)
    {
        var response = await RawAsync(client, method, path, token, body);
        var text = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(expected, $"{method} {path} answered {text}");
        return text.Length == 0 ? default : JsonSerializer.Deserialize<JsonElement>(text);
    }

    private static async Task ProblemAsync(HttpClient client, HttpMethod method, string path, string? token, object? body, HttpStatusCode status, string code)
    {
        var response = await RawAsync(client, method, path, token, body);
        var text = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(status, text);
        JsonSerializer.Deserialize<JsonElement>(text).GetProperty("code").GetString().Should().Be(code, text);
    }

    private sealed class FakeCognito : ICognitoUserReader
    {
        public Task<CognitoUser> GetAsync(string issuer, string username, CancellationToken cancellationToken) =>
            Task.FromResult(new CognitoUser($"{username}@example.com", true));
    }
}
