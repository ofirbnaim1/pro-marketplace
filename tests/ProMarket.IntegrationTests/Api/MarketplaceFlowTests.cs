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
using Npgsql;
using ProMarket.Api.DependencyInjection;
using ProMarket.IntegrationTests.DatabaseMigrator;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Identity.Application;
using Xunit;

namespace ProMarket.IntegrationTests.Api;

/// <summary>
/// The marketplace's first slice (docs/52, task M-1) through the real API host and a migrated PostgreSQL 18: the
/// seeded trades and cities for anyone, the owner's business page, trades and cities with validation, If-Match and
/// rule R-1, who may call each route, the audit without the page's text, and one business never reading or writing
/// another's, at the API and in row-level security. Fictional businesses only.
/// </summary>
public sealed class MarketplaceFlowTests(PostgresFixture postgres) : IClassFixture<PostgresFixture>, IDisposable
{
    private const string CustomerIssuer = "https://cognito-idp.eu-central-1.amazonaws.com/eu-central-1_Customers";
    private const string AirConditioning = "00000000-0000-7000-8000-00000000c001";
    private const string Plumbing = "00000000-0000-7000-8000-00000000c002";
    private const string Electrical = "00000000-0000-7000-8000-00000000c003";
    private const string Raanana = "00000000-0000-7000-8000-00000000d001";
    private const string Herzliya = "00000000-0000-7000-8000-00000000d004";

    private readonly RSA rsa = RSA.Create(2048);

    public void Dispose() => rsa.Dispose();

    [Fact]
    public async Task TradesAndCities_AreServedToAnyone_FromTheSeed_WithNoOtherKeys()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();

        var tradesResponse = await client.GetAsync("/api/v1/public/trades");
        var citiesResponse = await client.GetAsync("/api/v1/public/cities");

        tradesResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        tradesResponse.Headers.CacheControl!.ToString().Should().Be("public, max-age=3600");
        var trades = (await tradesResponse.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("items").EnumerateArray().ToList();
        trades.Select(t => $"{t.GetProperty("slug").GetString()} {t.GetProperty("name").GetString()} {t.GetProperty("licensed").GetBoolean()}")
            .Should().Equal("mizug-avir מיזוג אוויר False", "instalator אינסטלציה False", "chashmal חשמל True", "gaz טכנאי גז (גפ\"מ) True");
        trades.Select(t => t.GetProperty("id").GetString()).Should().Equal(AirConditioning, Plumbing, Electrical, "00000000-0000-7000-8000-00000000c004");
        trades[0].EnumerateObject().Select(p => p.Name).Should().BeEquivalentTo("id", "slug", "name", "licensed");

        citiesResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        citiesResponse.Headers.CacheControl!.ToString().Should().Be("public, max-age=3600");
        var cities = (await citiesResponse.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("items").EnumerateArray().ToList();
        cities.Select(c => $"{c.GetProperty("slug").GetString()} {c.GetProperty("name").GetString()} {c.GetProperty("area").GetString()}")
            .Should().Equal("raanana רעננה sharon", "kfar-saba כפר סבא sharon", "hod-hasharon הוד השרון sharon", "herzliya הרצליה sharon");
        cities[0].EnumerateObject().Select(p => p.Name).Should().BeEquivalentTo("id", "slug", "name", "area");

        (await client.GetAsync("/api/v1/PUBLIC/trades")).StatusCode.Should().Be(HttpStatusCode.NotFound, "public routes answer at their own spelling only");
    }

    [Fact]
    public async Task TheOwnersBusinessPage_ValidationVersionsListingAndAudit_EndToEnd()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (business, businessId) = await BusinessAsync(client, "owner", "מיזוג השרון");
        await JoinByInvitationAsync(client, business, "owner", "dana", "admin");
        await JoinByInvitationAsync(client, business, "owner", "noga", "client");

        // 1. Before the first save: no text, no lines, version 0, and R-1 says what is missing.
        var empty = await SendAsync(client, HttpMethod.Get, $"{business}/business/page", Customer("owner"));
        empty.GetProperty("displayName").GetString().Should().Be("מיזוג השרון");
        empty.GetProperty("about").ValueKind.Should().Be(JsonValueKind.Null);
        empty.GetProperty("verificationStatus").GetString().Should().Be("pending");
        empty.GetProperty("version").GetString().Should().Be("0");
        Missing(empty).Should().Equal("verification", "trade", "city", "picture");

        // 2. Only the owner: an admin and a client get 403 on every route, a caller without a token 401.
        foreach (var subject in new[] { "dana", "noga" })
        {
            (await RawAsync(client, HttpMethod.Get, $"{business}/business/page", Customer(subject))).StatusCode.Should().Be(HttpStatusCode.Forbidden);
            (await RawAsync(client, HttpMethod.Put, $"{business}/business/page", Customer(subject), Page("x"))).StatusCode.Should().Be(HttpStatusCode.Forbidden);
            (await RawAsync(client, HttpMethod.Put, $"{business}/business/trades", Customer(subject), new { tradeIds = new[] { AirConditioning } })).StatusCode.Should().Be(HttpStatusCode.Forbidden);
            (await RawAsync(client, HttpMethod.Put, $"{business}/business/cities", Customer(subject), new { cityIds = new[] { Raanana } })).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        }

        (await RawAsync(client, HttpMethod.Get, $"{business}/business/page", token: null)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        (await RawAsync(client, HttpMethod.Put, $"{business}/business/page", token: null, Page("x"))).StatusCode.Should().Be(HttpStatusCode.Unauthorized);

        // 3. Validation, field by field.
        await ProblemAsync(client, $"{business}/business/page", new { about = new string('א', 1501) }, "business.about_too_long");
        await ProblemAsync(client, $"{business}/business/page", new { yearsInBusiness = 81 }, "business.years_invalid");
        await ProblemAsync(client, $"{business}/business/page", new { priceLines = new[] { new { label = " ", priceFromIls = 1 } } }, "price_line.label_required");
        await ProblemAsync(client, $"{business}/business/page", new { priceLines = new[] { new { label = "התקנה", priceFromIls = 900, priceToIls = 500 } } }, "price_line.range_invalid");
        await ProblemAsync(client, $"{business}/business/trades", new { tradeIds = new[] { Guid.CreateVersion7() } }, "trade.not_found");
        await ProblemAsync(client, $"{business}/business/cities", new { cityIds = new[] { Guid.CreateVersion7() } }, "city.not_found");
        await ProblemAsync(client, $"{business}/business/trades", new { tradeIds = Enumerable.Range(0, 6).Select(_ => Guid.CreateVersion7()).ToArray() }, "business.too_many_trades");

        // 4. A save with If-Match: trimmed text, the lines in order, version 1; a stale version is 409; the same values change nothing.
        var saved = await SendAsync(client, HttpMethod.Put, $"{business}/business/page", Customer("owner"), Page("  מתקינים ומתקנים מזגנים בשרון  "), ifMatch: "0");
        saved.GetProperty("about").GetString().Should().Be("מתקינים ומתקנים מזגנים בשרון");
        saved.GetProperty("yearsInBusiness").GetInt32().Should().Be(12);
        saved.GetProperty("priceLines").EnumerateArray().Select(l => $"{l.GetProperty("label").GetString()} {l.GetProperty("priceFromIls").GetRawText()} {l.GetProperty("priceToIls").GetRawText()}")
            .Should().Equal("ביקור טכנאי 250 null", "התקנת מזגן 900 1500");
        saved.GetProperty("version").GetString().Should().Be("1");
        (await RawAsync(client, HttpMethod.Put, $"{business}/business/page", Customer("owner"), Page("אחר"), ifMatch: "0")).StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await SendAsync(client, HttpMethod.Put, $"{business}/business/page", Customer("owner"), Page("מתקינים ומתקנים מזגנים בשרון"))).GetProperty("version").GetString().Should().Be("1");

        // 5. Trades and cities: each id once, in the reference order; R-1 follows.
        var withTrades = await SendAsync(client, HttpMethod.Put, $"{business}/business/trades", Customer("owner"), new { tradeIds = new[] { Electrical, AirConditioning, Electrical } });
        withTrades.GetProperty("trades").EnumerateArray().Select(t => t.GetProperty("slug").GetString()).Should().Equal("mizug-avir", "chashmal");
        var withCities = await SendAsync(client, HttpMethod.Put, $"{business}/business/cities", Customer("owner"), new { cityIds = new[] { Raanana } });
        withCities.GetProperty("cities").EnumerateArray().Select(c => c.GetProperty("slug").GetString()).Should().Equal("raanana");
        Missing(withCities).Should().Equal("verification", "licence", "picture");
        withCities.GetProperty("version").GetString().Should().Be("1", "the version covers the page's own fields");

        // 6. Once approved with a picture, the next change lists the business, and the stored flag follows.
        await db.AsMasterAsync("UPDATE marketplace.businesses SET verification_status = 'approved' WHERE organization_id = $1", businessId);
        // The business has an electrical trade: R-1 also wants a licence in force (task TRUST-1).
        await db.AsMasterAsync(
            "INSERT INTO marketplace.business_licences (organization_id, id, trade_id, licence_type, number_enc, key_version, holder_name, expires_on, status, submitted_at, created_at, updated_at) VALUES ($1, $2, $3, 'רישיון חשמלאי', '\\x01', 1, 'דנה כהן', current_date + 365, 'approved', now(), now(), now())",
            businessId,
            Guid.CreateVersion7(),
            Guid.Parse(Electrical));
        var picture = Guid.CreateVersion7();
        await db.AsMasterAsync(
            "INSERT INTO media.media_objects (organization_id, id, purpose, owner_id, status, content_type, declared_bytes, created_by, created_at, updated_at) VALUES ($1, $2, 'studio_cover', $1, 'ready', 'image/webp', 100, $1, now(), now())",
            businessId,
            picture);
        await db.AsMasterAsync("INSERT INTO marketplace.business_pictures (organization_id, media_id, position) VALUES ($1, $2, 0)", businessId, picture);
        var listed = await SendAsync(client, HttpMethod.Put, $"{business}/business/cities", Customer("owner"), new { cityIds = new[] { Herzliya, Raanana } });
        listed.GetProperty("listing").GetProperty("listed").GetBoolean().Should().BeTrue();
        Missing(listed).Should().BeEmpty();
        (await db.AsMasterAsync("SELECT listed FROM marketplace.businesses WHERE organization_id = $1", businessId)).Should().Be(true);

        // 7. The audit names fields and reference ids, never the page's text.
        var audit = (string)(await db.AsMasterAsync(
            "SELECT string_agg(action || ' ' || data::text, ' | ' ORDER BY occurred_at) FROM audit.audit_events WHERE organization_id = $1 AND action LIKE 'business.%'",
            businessId))!;
        audit.Should().Contain("business.page.updated").And.Contain("business.trades.updated").And.Contain("business.cities.updated").And.Contain("business.listing.changed");
        audit.Should().Contain("\"fields\"").And.Contain(AirConditioning).And.NotContain("מזגנים").And.NotContain("ביקור טכנאי");
    }

    [Fact]
    public async Task OneBusiness_NeverReadsOrWritesAnothersPage()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (businessA, businessAId) = await BusinessAsync(client, "owner-a", "חשמל אלון");
        var (businessB, businessBId) = await BusinessAsync(client, "owner-b", "אינסטלציה ברק");
        await SendAsync(client, HttpMethod.Put, $"{businessA}/business/page", Customer("owner-a"), Page("העסק של A"));
        await SendAsync(client, HttpMethod.Put, $"{businessB}/business/page", Customer("owner-b"), Page("העסק של B"));

        // At the API: B's page is not found for A, on every route, as if it did not exist.
        (await RawAsync(client, HttpMethod.Get, $"{businessB}/business/page", Customer("owner-a"))).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await RawAsync(client, HttpMethod.Put, $"{businessB}/business/page", Customer("owner-a"), Page("נדרס"))).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await RawAsync(client, HttpMethod.Put, $"{businessB}/business/trades", Customer("owner-a"), new { tradeIds = new[] { Plumbing } })).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await RawAsync(client, HttpMethod.Put, $"{businessB}/business/cities", Customer("owner-a"), new { cityIds = new[] { Raanana } })).StatusCode.Should().Be(HttpStatusCode.NotFound);

        var b = await SendAsync(client, HttpMethod.Get, $"{businessB}/business/page", Customer("owner-b"));
        b.GetProperty("about").GetString().Should().Be("העסק של B");
        b.GetProperty("version").GetString().Should().Be("1");
        b.GetProperty("trades").GetArrayLength().Should().Be(0);
        b.GetProperty("cities").GetArrayLength().Should().Be(0);

        // In the database: the app role inside A's tenant sees and writes only A's rows.
        await using var unitOfWork = await UnitOfWork.BeginAsync(db, DatabaseRole.Application, Guid.CreateVersion7(), businessAId, CancellationToken.None);
        await using (var read = unitOfWork.Command("SELECT string_agg(organization_id::text, ',') FROM marketplace.businesses"))
        {
            (await read.ExecuteScalarAsync()).Should().Be(businessAId.ToString());
        }

        await using (var lines = unitOfWork.Command("SELECT count(*) FROM marketplace.price_lines WHERE organization_id = $1", businessBId))
        {
            (await lines.ExecuteScalarAsync()).Should().Be(0L);
        }

        await using var write = unitOfWork.Command("INSERT INTO marketplace.business_trades (organization_id, trade_id) VALUES ($1, $2)", businessBId, Guid.Parse(Plumbing));
        var across = () => write.ExecuteNonQueryAsync();
        (await across.Should().ThrowAsync<PostgresException>()).Which.SqlState.Should().Be("42501", "row-level security refuses another tenant's row");
    }

    [Fact]
    public async Task ThePublicBusinessPage_ShowsOnlyAPublishedPage_WithPublicFieldsOnly_AndNothingOfAnother()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (businessA, businessAId) = await BusinessAsync(client, "owner-a", "מיזוג אלון");
        var (businessB, businessBId) = await BusinessAsync(client, "owner-b", "אינסטלציה ברק");
        await SendAsync(client, HttpMethod.Put, $"{businessA}/business/page", Customer("owner-a"), Page("מתקינים מזגנים בשרון"));
        await SendAsync(client, HttpMethod.Put, $"{businessA}/business/trades", Customer("owner-a"), new { tradeIds = new[] { AirConditioning } });
        await SendAsync(client, HttpMethod.Put, $"{businessB}/business/page", Customer("owner-b"), new { about = "העסק של B", priceLines = new[] { new { label = "פתיחת סתימה", priceFromIls = 350 } } });
        await SendAsync(client, HttpMethod.Put, $"{businessB}/business/trades", Customer("owner-b"), new { tradeIds = new[] { Plumbing } });
        await SendAsync(client, HttpMethod.Put, $"{businessB}/business/cities", Customer("owner-b"), new { cityIds = new[] { Herzliya } });
        var slugA = (await SendAsync(client, HttpMethod.Get, $"{businessA}/business/page", Customer("owner-a"))).GetProperty("slug").GetString()!;
        var slugB = (await SendAsync(client, HttpMethod.Get, $"{businessB}/business/page", Customer("owner-b"))).GetProperty("slug").GetString()!;

        // 1. Not published yet (rule R-1 not met): the same 404 as a slug that does not exist, for anyone.
        (await RawAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{slugA}", token: null)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await RawAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{slugA}", Customer("owner-a"))).StatusCode.Should().Be(HttpStatusCode.NotFound, "the owner sees the public page only once it is published");
        var unknown = await RawAsync(client, HttpMethod.Get, "/api/v1/public/businesses/no-such-business", token: null);
        unknown.StatusCode.Should().Be(HttpStatusCode.NotFound);
        JsonSerializer.Deserialize<JsonElement>(await unknown.Content.ReadAsStringAsync()).GetProperty("code").GetString().Should().Be("business.not_found");

        // 2. A is approved, has a picture and a city: the next change lists it, and its page is public.
        await db.AsMasterAsync("UPDATE marketplace.businesses SET verification_status = 'approved' WHERE organization_id = $1", businessAId);
        var picture = Guid.CreateVersion7();
        await db.AsMasterAsync(
            "INSERT INTO media.media_objects (organization_id, id, purpose, owner_id, status, content_type, declared_bytes, created_by, created_at, updated_at) VALUES ($1, $2, 'studio_cover', $1, 'ready', 'image/webp', 100, $1, now(), now())",
            businessAId,
            picture);
        await db.AsMasterAsync("INSERT INTO marketplace.business_pictures (organization_id, media_id, position) VALUES ($1, $2, 0)", businessAId, picture);
        (await SendAsync(client, HttpMethod.Put, $"{businessA}/business/cities", Customer("owner-a"), new { cityIds = new[] { Raanana } }))
            .GetProperty("listing").GetProperty("listed").GetBoolean().Should().BeTrue();

        var response = await RawAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{slugA}", token: null);
        var text = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(HttpStatusCode.OK, text);
        response.Headers.CacheControl!.ToString().Should().Be("public, max-age=300");
        var page = JsonSerializer.Deserialize<JsonElement>(text);
        page.EnumerateObject().Select(p => p.Name).Should().BeEquivalentTo(PublicBusinessKeys);
        page.GetProperty("slug").GetString().Should().Be(slugA);
        page.GetProperty("displayName").GetString().Should().Be("מיזוג אלון");
        page.GetProperty("about").GetString().Should().Be("מתקינים מזגנים בשרון");
        page.GetProperty("yearsInBusiness").GetInt32().Should().Be(12);
        page.GetProperty("verified").GetBoolean().Should().BeTrue();
        page.GetProperty("trades").EnumerateArray().Select(t => t.GetProperty("slug").GetString()).Should().Equal("mizug-avir");
        page.GetProperty("cities").EnumerateArray().Select(c => c.GetProperty("slug").GetString()).Should().Equal("raanana");
        page.GetProperty("priceLines").EnumerateArray().Select(l => l.GetProperty("label").GetString()).Should().Equal("ביקור טכנאי", "התקנת מזגן");
        page.GetProperty("pictures").GetArrayLength().Should().Be(0, "this host has no picture store, so no URL can be signed; MarketplaceEndpointTests covers the URLs");

        // 3. Nothing of another business, and nothing about people: no ids, emails, B's text, lines, trades or cities.
        text.Should().NotContain(businessAId.ToString()).And.NotContain(businessBId.ToString())
            .And.NotContain("@example.com").And.NotContain("owner-a")
            .And.NotContain("העסק של B").And.NotContain("פתיחת סתימה").And.NotContain("instalator").And.NotContain("herzliya")
            .And.NotContain("verificationStatus").And.NotContain("listing").And.NotContain("version");
        (await RawAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{slugB}", token: null)).StatusCode.Should().Be(HttpStatusCode.NotFound, "B is not published");

        // 4. Published is checked at read time too: a suspended business or one whose approval was withdrawn is gone at once.
        await db.AsMasterAsync("UPDATE marketplace.businesses SET verification_status = 'suspended' WHERE organization_id = $1", businessAId);
        (await RawAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{slugA}", token: null)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        await db.AsMasterAsync("UPDATE marketplace.businesses SET verification_status = 'approved' WHERE organization_id = $1", businessAId);
        await db.AsMasterAsync("UPDATE organizations.organizations SET status = 'suspended' WHERE id = $1", businessAId);
        (await RawAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{slugA}", token: null)).StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    private static readonly string[] PublicBusinessKeys =
        ["slug", "displayName", "about", "yearsInBusiness", "verified", "trades", "cities", "priceLines", "pictures", "rating", "responseMinutes", "phone", "emergency", "hours", "licences"];

    private static object Page(string about) => new
    {
        about,
        yearsInBusiness = 12,
        priceLines = new object[]
        {
            new { label = "ביקור טכנאי", priceFromIls = 250 },
            new { label = "התקנת מזגן", priceFromIls = 900, priceToIls = 1500 }
        }
    };

    private static List<string?> Missing(JsonElement page) =>
        [.. page.GetProperty("listing").GetProperty("missing").EnumerateArray().Select(m => m.GetString())];

    private async Task ProblemAsync(HttpClient client, string path, object body, string code)
    {
        var response = await RawAsync(client, HttpMethod.Put, path, Customer("owner"), body);
        var text = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(HttpStatusCode.BadRequest, text);
        JsonSerializer.Deserialize<JsonElement>(text).GetProperty("code").GetString().Should().Be(code);
    }

    private async Task<(string Path, Guid Id)> BusinessAsync(HttpClient client, string owner, string displayName)
    {
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer(owner));
        var created = await SendAsync(client, HttpMethod.Post, "/api/v1/organizations", Customer(owner), new { displayName, slug = $"biz-{Guid.NewGuid():N}"[..20] }, HttpStatusCode.Created);
        var id = created.GetProperty("id").GetGuid();
        return ($"/api/v1/organizations/{id}", id);
    }

    private async Task JoinByInvitationAsync(HttpClient client, string business, string owner, string subject, string role)
    {
        var invitation = await SendAsync(client, HttpMethod.Post, $"{business}/invitations", Customer(owner), new { email = $"{subject}@example.com", role }, HttpStatusCode.Created);
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer(subject));
        await SendAsync(client, HttpMethod.Post, "/api/v1/invitations/accept", Customer(subject), new { token = invitation.GetProperty("link").GetString()!.Split('#')[^1] });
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
            });
        });
    }

    private string Customer(string subject)
    {
        var now = DateTime.UtcNow;
        return new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = CustomerIssuer,
            Subject = new ClaimsIdentity(
            [
                new Claim("sub", subject), new Claim("username", subject), new Claim("token_use", "access"),
                new Claim("client_id", "customer-client"),
                new Claim("auth_time", new DateTimeOffset(now.AddHours(-1)).ToUnixTimeSeconds().ToString(CultureInfo.InvariantCulture))
            ]),
            NotBefore = now.AddMinutes(-1),
            IssuedAt = now.AddMinutes(-1),
            Expires = now.AddMinutes(10),
            SigningCredentials = new SigningCredentials(new RsaSecurityKey(rsa) { KeyId = "test-key" }, SecurityAlgorithms.RsaSha256)
        });
    }

    private static async Task<HttpResponseMessage> RawAsync(HttpClient client, HttpMethod method, string path, string? token, object? body = null, string? ifMatch = null)
    {
        using var request = new HttpRequestMessage(method, path);
        if (token is not null)
        {
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }

        if (ifMatch is not null)
        {
            request.Headers.TryAddWithoutValidation("If-Match", ifMatch);
        }

        if (body is not null)
        {
            request.Content = JsonContent.Create(body, body.GetType());
        }

        return await client.SendAsync(request);
    }

    private static async Task<JsonElement> SendAsync(HttpClient client, HttpMethod method, string path, string token, object? body = null, HttpStatusCode expected = HttpStatusCode.OK, string? ifMatch = null)
    {
        var response = await RawAsync(client, method, path, token, body, ifMatch);
        var text = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(expected, $"{method} {path} answered {text}");
        return text.Length == 0 ? default : JsonSerializer.Deserialize<JsonElement>(text);
    }

    private sealed class FakeCognito : ICognitoUserReader
    {
        public Task<CognitoUser> GetAsync(string issuer, string username, CancellationToken cancellationToken) =>
            Task.FromResult(new CognitoUser($"{username}@example.com", true));
    }
}
