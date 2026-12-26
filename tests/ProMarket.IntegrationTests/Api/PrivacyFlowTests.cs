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
/// Privacy rights end to end (task PRIV-1, amendment 13) through the real API host and a migrated PostgreSQL 18: a
/// customer who wrote to a business and reviewed it downloads their data, the owner downloads the business's data,
/// and the customer's erasure leaves the business a thread without the customer's words and a "former customer"
/// review. Fictional businesses and people only.
/// </summary>
public sealed class PrivacyFlowTests(PostgresFixture postgres) : IClassFixture<PostgresFixture>, IDisposable
{
    private const string CustomerIssuer = "https://cognito-idp.eu-central-1.amazonaws.com/eu-central-1_Customers";
    private const string AirConditioning = "00000000-0000-7000-8000-00000000c001";
    private const string Raanana = "00000000-0000-7000-8000-00000000d001";
    private const string Herzliya = "00000000-0000-7000-8000-00000000d004";

    private readonly RSA rsa = RSA.Create(2048);

    public void Dispose() => rsa.Dispose();

    [Fact]
    public async Task ACustomer_ExportsTheirData_TheOwnerExportsTheBusiness_AndErasureLeavesNoCustomerWords()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (business, businessId, slug) = await PublishedBusinessAsync(db, client, "owner", "מיזוג השרון");
        await JoinByInvitationAsync(client, business, "owner", "dana", "staff");

        // The customer writes, the business answers, and the customer reviews by the business's link.
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Token("noa"));
        await SendAsync(client, HttpMethod.Patch, "/api/v1/me", Token("noa"), new { displayName = "נועה לוי" });
        var inquiry = await SendAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Token("noa"), Draft(slug), HttpStatusCode.Created);
        var inquiryId = inquiry.GetProperty("id").GetGuid();
        await SendAsync(client, HttpMethod.Post, $"{business}/inquiries/{inquiryId}/messages", Token("owner"), new { body = "נגיע מחר בשמונה" }, HttpStatusCode.Created);
        await SendAsync(client, HttpMethod.Post, $"/api/v1/me/inquiries/{inquiryId}/messages", Token("noa"), new { body = "הכתובת היא רחוב הפרחים 3" }, HttpStatusCode.Created);
        var request = await SendAsync(client, HttpMethod.Post, $"{business}/business/review-requests", Token("owner"), new { phone = "050-111-2233", customerName = "נועה מהפרחים" }, HttpStatusCode.Created);
        var token = request.GetProperty("link").GetString()!.Split('#')[^1];
        var review = await SendAsync(
            client,
            HttpMethod.Post,
            "/api/v1/reviews",
            Token("noa"),
            new { token, phone = "0501112233", scoreQuality = 5, scorePrice = 4, scoreTime = 5, scoreAttitude = 5, text = "הגיעו בזמן ועבדו נקי" },
            HttpStatusCode.Created);
        var reviewId = review.GetProperty("reviewId").GetGuid();

        // 1. The customer's export needs a recent sign-in, then holds the account, the chat and the review.
        await ProblemAsync(client, HttpMethod.Get, "/api/v1/me/export", Token("noa", recent: false), HttpStatusCode.Unauthorized, "auth.step_up_required");
        var response = await RawAsync(client, HttpMethod.Get, "/api/v1/me/export", Token("noa"));
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        response.Content.Headers.ContentDisposition!.DispositionType.Should().Be("attachment");
        response.Headers.CacheControl!.NoStore.Should().BeTrue();
        var text = await response.Content.ReadAsStringAsync();
        var mine = JsonSerializer.Deserialize<JsonElement>(text);
        mine.GetProperty("format").GetString().Should().Be("promarket.customer-export");
        mine.GetProperty("account").GetProperty("email").GetString().Should().Be("noa@example.com");
        mine.GetProperty("account").GetProperty("displayName").GetString().Should().Be("נועה לוי");
        var exported = mine.GetProperty("inquiries")[0];
        exported.GetProperty("trade").GetString().Should().NotBeNullOrEmpty();
        exported.GetProperty("messages").EnumerateArray().Select(m => m.GetProperty("author").GetString()).Should().Equal("customer", "business", "customer");
        mine.GetProperty("reviews")[0].GetProperty("text").GetString().Should().Be("הגיעו בזמן ועבדו נקי");
        mine.GetProperty("reviewLinks").GetArrayLength().Should().Be(1);
        mine.GetProperty("businesses").EnumerateArray().Select(b => b.GetProperty("displayName").GetString()).Should().Contain("מיזוג השרון");
        mine.GetProperty("businessRecords")[0].GetProperty("source").GetString().Should().Be("inquiry");
        text.Should().NotContain("phoneHash").And.NotContain("token").And.NotContain("נועה מהפרחים", "the business's own label for a customer is not the customer's data to see");

        // 2. The owner's business export: the page, the customer as rule R-6 shows them, the chat, the review, the link.
        await ProblemAsync(client, HttpMethod.Get, $"{business}/business/export", Token("dana"), HttpStatusCode.Forbidden, null);
        var ours = await SendAsync(client, HttpMethod.Get, $"{business}/business/export", Token("owner"));
        ours.GetProperty("format").GetString().Should().Be("promarket.business-export");
        ours.GetProperty("business").GetProperty("slug").GetString().Should().Be(slug);
        ours.GetProperty("trades").EnumerateArray().Should().ContainSingle();
        ours.GetProperty("team").GetArrayLength().Should().Be(2);
        var customer = ours.GetProperty("customers").EnumerateArray().Single();
        customer.GetProperty("contacts").EnumerateArray().Select(c => c.GetProperty("value").GetString()).Should().Contain("noa@example.com");
        ours.GetProperty("inquiries")[0].GetProperty("messages").GetArrayLength().Should().Be(3);
        ours.GetProperty("reviews")[0].GetProperty("shownName").GetString().Should().NotBe("former customer");
        ours.GetProperty("reviewRequests")[0].GetProperty("phoneLast4").GetString().Should().Be("2233");
        ours.GetRawText().Should().NotContain("phoneHash").And.NotContain("tokenHash");
        (await db.AsMasterAsync("SELECT count(*) FROM audit.audit_events WHERE action IN ('account.exported', 'business.exported')")).Should().Be(2L);

        // 3. Erasure: DELETE /me as the customer.
        await db.AsMasterAsync(
            "INSERT INTO identity.phone_sign_in_challenges (id, phone_e164, purpose, account_id, code_hash, channel, created_at, expires_at, max_attempts) SELECT $1, '+972501112233', 'link', id, $2, 'whatsapp', now(), now() + interval '5 minutes', 5 FROM identity.user_accounts WHERE email = 'noa@example.com'",
            Guid.CreateVersion7(),
            new byte[32]);
        await SendAsync(client, HttpMethod.Delete, "/api/v1/me", Token("noa"), new { confirmEmail = "noa@example.com" }, HttpStatusCode.NoContent);

        // The business keeps its thread: its own message, the customer's places without words, the inquiry closed.
        var bodies = (string)(await db.AsMasterAsync(
            "SELECT string_agg(author || ':' || coalesce(body, '-') || ':' || (erased_at IS NOT NULL), '|' ORDER BY created_at, id) FROM marketplace.inquiry_messages WHERE inquiry_id = $1",
            inquiryId))!;
        bodies.Should().Be("customer:-:True|business:נגיע מחר בשמונה:False|customer:-:True".Replace("True", "true").Replace("False", "false"));
        (await db.AsMasterAsync("SELECT description || '|' || status || '|' || coalesce(neighbourhood, '-') || '|' || (customer_account_id IS NULL) FROM marketplace.inquiries WHERE id = $1", inquiryId))
            .Should().Be($"{CustomerErasure.ErasedText}|closed|-|true");

        // The person the inquiry made is anonymized; the review stays without the name.
        (await db.AsMasterAsync("SELECT status || '|' || display_name FROM people.people WHERE organization_id = $1 AND source = 'inquiry'", businessId)).Should().Be("anonymized|נמחק");
        (await db.AsMasterAsync("SELECT count(*) FROM people.contact_points cp JOIN people.people p ON p.organization_id = cp.organization_id AND p.id = cp.person_id WHERE p.organization_id = $1 AND p.source = 'inquiry'", businessId))
            .Should().Be(0L);
        (await db.AsMasterAsync("SELECT (reviewer_name IS NULL)::text || '|' || text FROM marketplace.reviews WHERE id = $1", reviewId)).Should().Be("true|הגיעו בזמן ועבדו נקי");
        (await db.AsMasterAsync("SELECT count(*) FROM identity.phone_sign_in_challenges")).Should().Be(0L);

        // The audit holds counts, never the words or the name.
        var audit = (string)(await db.AsMasterAsync("SELECT data::text FROM audit.audit_events WHERE action = 'customer.erased' AND organization_id = $1", businessId))!;
        audit.Should().Contain("\"inquiries\": 1").And.NotContain("נועה").And.NotContain("הפרחים");

        // The owner's next export shows the erased thread and a former customer's review; the inbox still opens.
        var after = await SendAsync(client, HttpMethod.Get, $"{business}/business/export", Token("owner"));
        after.GetProperty("reviews")[0].GetProperty("shownName").GetString().Should().Be("former customer");
        after.GetProperty("inquiries")[0].GetProperty("erasedByCustomerAt").ValueKind.Should().Be(JsonValueKind.String);
        after.GetRawText().Should().NotContain("רחוב הפרחים").And.NotContain("noa@example.com");
        await SendAsync(client, HttpMethod.Get, $"{business}/inquiries/{inquiryId}", Token("owner"));
    }

    private static object Draft(string slug) => new
    {
        businessSlug = slug,
        tradeId = AirConditioning,
        cityId = Raanana,
        description = "המזגן בסלון מטפטף מים כבר יומיים",
        urgency = "this_week",
        preferredTime = "בוקר",
        neighbourhood = "מרכז העיר"
    };

    private async Task<(string Path, Guid Id, string Slug)> PublishedBusinessAsync(MigratedDatabase db, HttpClient client, string owner, string displayName)
    {
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Token(owner));
        var created = await SendAsync(client, HttpMethod.Post, "/api/v1/organizations", Token(owner), new { displayName, slug = $"biz-{Guid.NewGuid():N}"[..20] }, HttpStatusCode.Created);
        var id = created.GetProperty("id").GetGuid();
        var business = $"/api/v1/organizations/{id}";
        await SendAsync(client, HttpMethod.Put, $"{business}/business/page", Token(owner), new { about = "מתקינים ומתקנים מזגנים" });
        await SendAsync(client, HttpMethod.Put, $"{business}/business/trades", Token(owner), new { tradeIds = new[] { AirConditioning } });
        await db.AsMasterAsync("UPDATE marketplace.businesses SET verification_status = 'approved' WHERE organization_id = $1", id);
        var picture = Guid.CreateVersion7();
        await db.AsMasterAsync(
            "INSERT INTO media.media_objects (organization_id, id, purpose, owner_id, status, content_type, declared_bytes, created_by, created_at, updated_at) VALUES ($1, $2, 'studio_cover', $1, 'ready', 'image/webp', 100, $1, now(), now())",
            id,
            picture);
        await db.AsMasterAsync("INSERT INTO marketplace.business_pictures (organization_id, media_id, position) VALUES ($1, $2, 0)", id, picture);
        await SendAsync(client, HttpMethod.Put, $"{business}/business/cities", Token(owner), new { cityIds = new[] { Raanana, Herzliya } });
        var page = await SendAsync(client, HttpMethod.Put, $"{business}/business/cities", Token(owner), new { cityIds = new[] { Raanana } });
        return (business, id, page.GetProperty("slug").GetString()!);
    }

    private async Task JoinByInvitationAsync(HttpClient client, string business, string owner, string subject, string role)
    {
        var invitation = await SendAsync(client, HttpMethod.Post, $"{business}/invitations", Token(owner), new { email = $"{subject}@example.com", role }, HttpStatusCode.Created);
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Token(subject));
        await SendAsync(client, HttpMethod.Post, "/api/v1/invitations/accept", Token(subject), new { token = invitation.GetProperty("link").GetString()!.Split('#')[^1] });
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

    private static async Task ProblemAsync(HttpClient client, HttpMethod method, string path, string token, HttpStatusCode status, string? code)
    {
        var response = await RawAsync(client, method, path, token);
        var text = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(status, text);
        if (code is not null)
        {
            JsonSerializer.Deserialize<JsonElement>(text).GetProperty("code").GetString().Should().Be(code);
        }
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
