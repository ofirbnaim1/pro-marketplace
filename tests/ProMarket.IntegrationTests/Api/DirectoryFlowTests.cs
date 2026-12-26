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
using ProMarket.Platform.Modules.Marketplace.Application;
using Xunit;

namespace ProMarket.IntegrationTests.Api;

/// <summary>
/// The directory (docs/54, task M-3) through the real API host and a migrated PostgreSQL 18: only public businesses
/// (rule R-1, active, approved, live subscription) are listed, ranked and paged by keyset, filtered by trade, city and
/// free text, with public keys only; the read model follows page changes in the owner's transaction, a stale row is
/// never served, and the daily rebuild equals the incremental writes. Fictional businesses only.
/// </summary>
public sealed class DirectoryFlowTests(PostgresFixture postgres) : IClassFixture<PostgresFixture>, IDisposable
{
    private const string CustomerIssuer = "https://cognito-idp.eu-central-1.amazonaws.com/eu-central-1_Customers";
    private const string AirConditioning = "00000000-0000-7000-8000-00000000c001";
    private const string Plumbing = "00000000-0000-7000-8000-00000000c002";
    private const string Raanana = "00000000-0000-7000-8000-00000000d001";
    private const string Herzliya = "00000000-0000-7000-8000-00000000d004";

    private static readonly string[] EntryKeys =
        ["slug", "displayName", "summary", "coverUrl", "ratingAverage", "ratingCount", "yearsInBusiness", "verified", "priceFromIls", "responseMinutes", "trades", "cities", "emergency", "openNow", "licenceLabel"];

    private readonly RSA rsa = RSA.Create(2048);

    public void Dispose() => rsa.Dispose();

    [Fact]
    public async Task TheDirectory_ListsOnlyPublicBusinesses_RankedFilteredAndPaged_WithPublicKeysOnly()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();

        // A: complete page (about, price list, picture), air conditioning in Raanana.
        var a = await ListedBusinessAsync(db, client, "owner-a", "מיזוג אלון", [AirConditioning], [Raanana], about: "מתקינים ומתקנים מזגנים בשרון", prices: true);
        // B: no about and no price list, air conditioning and plumbing in Raanana and Herzliya.
        var b = await ListedBusinessAsync(db, client, "owner-b", "ברק שירותים", [AirConditioning, Plumbing], [Raanana, Herzliya], about: null, prices: false);
        // C: a full page in Herzliya, never approved: not listed.
        var (cPath, cId) = await BusinessAsync(client, "owner-c", "אינסטלציה גיל");
        await SendAsync(client, HttpMethod.Put, $"{cPath}/business/page", Customer("owner-c"), new { about = "פתיחת סתימות 24/7" });
        await SendAsync(client, HttpMethod.Put, $"{cPath}/business/trades", Customer("owner-c"), new { tradeIds = new[] { Plumbing } });
        await SendAsync(client, HttpMethod.Put, $"{cPath}/business/cities", Customer("owner-c"), new { cityIds = new[] { Herzliya } });

        // 1. Trade and city: A before B (completeness), public keys only, a minute in any cache.
        var response = await client.GetAsync("/api/v1/public/directory?trade=mizug-avir&city=raanana");
        var text = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(HttpStatusCode.OK, text);
        response.Headers.CacheControl!.ToString().Should().Be("public, max-age=60");
        var page = JsonSerializer.Deserialize<JsonElement>(text);
        page.EnumerateObject().Select(p => p.Name).Should().BeEquivalentTo("trade", "city", "items", "nextCursor");
        page.GetProperty("trade").GetProperty("name").GetString().Should().Be("מיזוג אוויר");
        page.GetProperty("city").GetProperty("name").GetString().Should().Be("רעננה");
        Slugs(page).Should().Equal(a.Slug, b.Slug);
        var first = page.GetProperty("items")[0];
        first.EnumerateObject().Select(p => p.Name).Should().BeEquivalentTo(EntryKeys);
        first.GetProperty("displayName").GetString().Should().Be("מיזוג אלון");
        first.GetProperty("summary").GetString().Should().Be("מתקינים ומתקנים מזגנים בשרון");
        first.GetProperty("priceFromIls").GetInt32().Should().Be(250);
        first.GetProperty("verified").GetBoolean().Should().BeTrue();
        first.GetProperty("ratingCount").GetInt32().Should().Be(0);
        first.GetProperty("ratingAverage").ValueKind.Should().Be(JsonValueKind.Null);
        page.GetProperty("items")[1].GetProperty("trades").EnumerateArray().Select(t => t.GetProperty("slug").GetString()).Should().Equal("mizug-avir", "instalator");
        page.GetProperty("items")[1].GetProperty("cities").EnumerateArray().Select(c => c.GetProperty("slug").GetString()).Should().Equal("raanana", "herzliya");
        page.GetProperty("nextCursor").ValueKind.Should().Be(JsonValueKind.Null);
        text.Should().NotContain(a.Id.ToString()).And.NotContain(b.Id.ToString()).And.NotContain(cId.ToString())
            .And.NotContain("@example.com").And.NotContain("owner-").And.NotContain("rankScore").And.NotContain("organizationId");

        // 2. Filters: the unlisted C never shows; a trade's or a city's landing list; free text; nothing for a minimum rating yet.
        Slugs(await SearchAsync(client, "/api/v1/public/directory?trade=instalator")).Should().Equal(b.Slug);
        Slugs(await SearchAsync(client, "/api/v1/public/directory?city=herzliya")).Should().Equal(b.Slug);
        Slugs(await SearchAsync(client, "/api/v1/public/directory")).Should().Equal(a.Slug, b.Slug);
        Slugs(await SearchAsync(client, "/api/v1/public/directory?q=" + Uri.EscapeDataString("מזגנים"))).Should().Equal(a.Slug);
        Slugs(await SearchAsync(client, "/api/v1/public/directory?q=" + Uri.EscapeDataString("ברק"))).Should().Equal(b.Slug);
        Slugs(await SearchAsync(client, "/api/v1/public/directory?q=" + Uri.EscapeDataString("סתימות"))).Should().BeEmpty("C is not listed");
        Slugs(await SearchAsync(client, "/api/v1/public/directory?q=%25")).Should().BeEmpty("a wildcard is searched as text");
        Slugs(await SearchAsync(client, "/api/v1/public/directory?minRating=4")).Should().BeEmpty();

        // 3. Keyset paging: one a page, A then B, then no cursor.
        var one = await SearchAsync(client, "/api/v1/public/directory?trade=mizug-avir&limit=1");
        Slugs(one).Should().Equal(a.Slug);
        var cursor = one.GetProperty("nextCursor").GetString()!;
        var two = await SearchAsync(client, $"/api/v1/public/directory?trade=mizug-avir&limit=1&cursor={Uri.EscapeDataString(cursor)}");
        Slugs(two).Should().Equal(b.Slug);
        two.GetProperty("nextCursor").ValueKind.Should().Be(JsonValueKind.Null);

        // 3b. Sorts (the customer's choice): rating, most reviews, fastest reply; each pages by its own key.
        await db.AsMasterAsync("UPDATE marketplace.directory_entries SET rating_avg = 4.0, rating_count = 2, response_minutes_p50 = 60 WHERE organization_id = $1", a.Id);
        await db.AsMasterAsync("UPDATE marketplace.directory_entries SET rating_avg = 4.9, rating_count = 1, response_minutes_p50 = 10 WHERE organization_id = $1", b.Id);
        Slugs(await SearchAsync(client, "/api/v1/public/directory?trade=mizug-avir&sort=rating")).Should().Equal(b.Slug, a.Slug);
        Slugs(await SearchAsync(client, "/api/v1/public/directory?trade=mizug-avir&sort=reviews")).Should().Equal(a.Slug, b.Slug);
        Slugs(await SearchAsync(client, "/api/v1/public/directory?trade=mizug-avir&sort=reply")).Should().Equal(b.Slug, a.Slug);
        Slugs(await SearchAsync(client, "/api/v1/public/directory?trade=mizug-avir&sort=recommended")).Should().Equal(a.Slug, b.Slug);
        var byRating = await SearchAsync(client, "/api/v1/public/directory?trade=mizug-avir&sort=rating&limit=1");
        Slugs(byRating).Should().Equal(b.Slug);
        var ratingCursor = byRating.GetProperty("nextCursor").GetString()!;
        Slugs(await SearchAsync(client, $"/api/v1/public/directory?trade=mizug-avir&sort=rating&limit=1&cursor={Uri.EscapeDataString(ratingCursor)}")).Should().Equal(a.Slug);
        await ProblemAsync(client, "/api/v1/public/directory?sort=cheapest", HttpStatusCode.BadRequest, "directory.sort_invalid");

        // 4. Errors: unknown trade or city 404, a bad cursor or limit 400.
        await ProblemAsync(client, "/api/v1/public/directory?trade=no-such-trade", HttpStatusCode.NotFound, "trade.not_found");
        await ProblemAsync(client, "/api/v1/public/directory?city=eilat", HttpStatusCode.NotFound, "city.not_found");
        await ProblemAsync(client, "/api/v1/public/directory?cursor=not-a-cursor", HttpStatusCode.BadRequest, "directory.cursor_invalid");
        await ProblemAsync(client, "/api/v1/public/directory?limit=500", HttpStatusCode.BadRequest, "directory.limit_invalid");

        // 5. Counts per trade and city, listed businesses only.
        var counts = (await SearchAsync(client, "/api/v1/public/directory/counts")).GetProperty("items").EnumerateArray()
            .Select(c => $"{c.GetProperty("trade").GetString()}/{c.GetProperty("city").GetString()}={c.GetProperty("businesses").GetInt32()}");
        counts.Should().Equal("mizug-avir/raanana=2", "mizug-avir/herzliya=1", "instalator/raanana=1", "instalator/herzliya=1");

        // 5b. The sitemap's slug list (PERF-1): listed businesses only, in slug order, keyset pages, slugs and nothing else.
        var expected = new[] { a.Slug, b.Slug }.Order(StringComparer.Ordinal).ToArray();
        var slugList = await SearchAsync(client, "/api/v1/public/directory/slugs");
        slugList.EnumerateObject().Select(p => p.Name).Should().BeEquivalentTo("items", "nextCursor");
        slugList.GetProperty("items").EnumerateArray().Select(s => s.GetString()).Should().Equal(expected);
        slugList.GetProperty("nextCursor").ValueKind.Should().Be(JsonValueKind.Null);
        var slugOne = await SearchAsync(client, "/api/v1/public/directory/slugs?limit=1");
        slugOne.GetProperty("items").EnumerateArray().Select(s => s.GetString()).Should().Equal(expected[0]);
        var slugCursor = slugOne.GetProperty("nextCursor").GetString()!;
        var slugTwo = await SearchAsync(client, $"/api/v1/public/directory/slugs?limit=1&cursor={Uri.EscapeDataString(slugCursor)}");
        slugTwo.GetProperty("items").EnumerateArray().Select(s => s.GetString()).Should().Equal(expected[1]);
        slugTwo.GetProperty("nextCursor").ValueKind.Should().Be(JsonValueKind.Null);
        await ProblemAsync(client, "/api/v1/public/directory/slugs?limit=1001", HttpStatusCode.BadRequest, "directory.limit_invalid");
        await ProblemAsync(client, "/api/v1/public/directory/slugs?cursor=%25%25", HttpStatusCode.BadRequest, "directory.cursor_invalid");

        // 6. Public is checked at read time: a suspended approval hides B at once though its row is still there.
        await db.AsMasterAsync("UPDATE marketplace.businesses SET verification_status = 'suspended' WHERE organization_id = $1", b.Id);
        Slugs(await SearchAsync(client, "/api/v1/public/directory")).Should().Equal(a.Slug);
        (await SearchAsync(client, "/api/v1/public/directory/slugs")).GetProperty("items").EnumerateArray().Select(s => s.GetString()).Should().Equal(a.Slug);
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.directory_entries WHERE organization_id = $1", b.Id)).Should().Be(1L);

        // ... and the daily rebuild removes the stale row; an owner's change that unlists A removes A's in the same transaction.
        (await DirectoryIndex.RebuildAsync(db, TimeProvider.System, CancellationToken.None)).Should().Be(1);
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.directory_entries WHERE organization_id = $1", b.Id)).Should().Be(0L);
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.directory_trade_city WHERE organization_id = $1", b.Id)).Should().Be(0L);
        await SendAsync(client, HttpMethod.Put, $"{a.Path}/business/cities", Customer("owner-a"), new { cityIds = Array.Empty<string>() });
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.directory_entries")).Should().Be(0L);
        Slugs(await SearchAsync(client, "/api/v1/public/directory")).Should().BeEmpty();
    }

    [Fact]
    public async Task TheRebuild_EqualsTheIncrementalWrites_AndTakesTheRatingFromTheReviews()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var a = await ListedBusinessAsync(db, client, "owner-a", "מיזוג אלון", [AirConditioning], [Raanana, Herzliya], about: "מזגנים", prices: true);
        await ListedBusinessAsync(db, client, "owner-b", "ברק שירותים", [Plumbing], [Herzliya], about: null, prices: false);
        const string Snapshot =
            """
            SELECT string_agg(format('%s %s %s %s %s %s', e.slug, e.summary, e.price_from_ils, e.rank_score, e.rating_count,
                   (SELECT string_agg(tc.trade_id::text || tc.city_id::text, ',' ORDER BY tc.trade_id, tc.city_id)
                    FROM marketplace.directory_trade_city tc WHERE tc.organization_id = e.organization_id)), ' | ' ORDER BY e.slug)
            FROM marketplace.directory_entries e
            """;

        var incremental = await db.AsMasterAsync(Snapshot);
        (await DirectoryIndex.RebuildAsync(db, TimeProvider.System, CancellationToken.None)).Should().Be(2);
        (await db.AsMasterAsync(Snapshot)).Should().Be(incremental, "the rebuild writes what the owner's changes wrote");
        (await DirectoryIndex.RebuildAsync(db, TimeProvider.System, CancellationToken.None)).Should().Be(2);
        (await db.AsMasterAsync(Snapshot)).Should().Be(incremental, "and is idempotent");

        // Reviews (M-8): the rating comes from the published reviews themselves, so a refresh writes it and it raises the rank.
        var before = (decimal)(await db.AsMasterAsync("SELECT rank_score FROM marketplace.directory_entries WHERE organization_id = $1", a.Id))!;
        await db.AsMasterAsync(
            """
            WITH requests AS (
                INSERT INTO marketplace.review_requests (organization_id, id, source, token_hash, phone_hash, phone_last4, sent_at, expires_at, used_at)
                SELECT $1, gen_random_uuid(), 'review_request', decode(md5(n::text || $1::text), 'hex'), '\x01', '1234', now(), now() + interval '30 days', now()
                FROM generate_series(1, 30) n
                RETURNING id)
            INSERT INTO marketplace.reviews (organization_id, id, reviewer_name, source, request_id, score_quality, score_price, score_time, score_attitude, created_at, created_on, updated_at)
            SELECT $1, gen_random_uuid(), 'דנה כ׳', 'review_request', id, 5, 5, 5, 5, now(), current_date, now() FROM requests
            """,
            a.Id);
        await DirectoryIndex.RebuildAsync(db, TimeProvider.System, CancellationToken.None);
        ((decimal)(await db.AsMasterAsync("SELECT rank_score FROM marketplace.directory_entries WHERE organization_id = $1", a.Id))!).Should().BeGreaterThan(before);
        (await db.AsMasterAsync("SELECT rating_count FROM marketplace.directory_entries WHERE organization_id = $1", a.Id)).Should().Be(30);
        (await db.AsMasterAsync("SELECT rating_avg FROM marketplace.directory_entries WHERE organization_id = $1", a.Id)).Should().Be(5m);
        Slugs(await SearchAsync(client, "/api/v1/public/directory?minRating=4.5")).Should().Equal(a.Slug);
    }

    [Fact]
    public async Task TheLocalDemoSeed_ListsTwentyBusinesses_AsTheRebuildWould_AndRefusesWithoutTheSwitch()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var seed = await File.ReadAllTextAsync(Path.Combine(RepositoryRoot(), "tools", "database", "seed-local-directory.sql"));

        // Without the switch it changes nothing: never on production by accident.
        var refused = () => db.AsMasterAsync(seed);
        (await refused.Should().ThrowAsync<Npgsql.PostgresException>()).Which.MessageText.Should().Contain("demo seed refused");
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.businesses")).Should().Be(0L);

        // With it: twenty listed businesses, every trade in every city, idempotent.
        await db.AsMasterAsync("SET promarket.allow_demo_seed = 'on';\n" + seed);
        await db.AsMasterAsync("SET promarket.allow_demo_seed = 'on';\n" + seed);
        var all = await SearchAsync(client, "/api/v1/public/directory?limit=50");
        all.GetProperty("items").GetArrayLength().Should().Be(20);
        var counts = (await SearchAsync(client, "/api/v1/public/directory/counts")).GetProperty("items").GetArrayLength();
        counts.Should().Be(12, "three trades in four cities");
        Slugs(await SearchAsync(client, "/api/v1/public/directory?trade=mizug-avir&city=raanana")).Should().NotBeEmpty();

        // The seed's directory rows are what DirectoryIndex writes: the rebuild changes nothing.
        const string Snapshot =
            """
            SELECT string_agg(format('%s %s %s %s %s %s %s', e.slug, e.summary, e.cover_media_id, e.price_from_ils, e.years_in_business, e.rank_score,
                   (SELECT string_agg(tc.trade_id::text || tc.city_id::text, ',' ORDER BY tc.trade_id, tc.city_id)
                    FROM marketplace.directory_trade_city tc WHERE tc.organization_id = e.organization_id)), ' | ' ORDER BY e.slug)
            FROM marketplace.directory_entries e
            """;
        var seeded = await db.AsMasterAsync(Snapshot);
        (await DirectoryIndex.RebuildAsync(db, TimeProvider.System, CancellationToken.None)).Should().Be(20);
        (await db.AsMasterAsync(Snapshot)).Should().Be(seeded);

        // Every seeded page is public, and no seeded text names a person: no emails, no phone numbers.
        var page = await SearchAsync(client, "/api/v1/public/businesses/demo-kor-hasharon");
        page.GetProperty("displayName").GetString().Should().Be("קור השרון מיזוג אוויר");
        seed.Should().NotContain("@").And.NotMatchRegex(@"05\d-?\d{7}");
    }

    private static string RepositoryRoot()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null && !File.Exists(Path.Combine(directory.FullName, "ProMarket.sln")))
        {
            directory = directory.Parent;
        }

        return directory?.FullName ?? throw new InvalidOperationException("ProMarket.sln not found above the test binaries.");
    }

    private static List<string?> Slugs(JsonElement page) =>
        [.. page.GetProperty("items").EnumerateArray().Select(e => e.GetProperty("slug").GetString())];

    private static async Task<JsonElement> SearchAsync(HttpClient client, string path)
    {
        var response = await client.GetAsync(path);
        var text = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(HttpStatusCode.OK, $"{path} answered {text}");
        return JsonSerializer.Deserialize<JsonElement>(text);
    }

    private static async Task ProblemAsync(HttpClient client, string path, HttpStatusCode status, string code)
    {
        var response = await client.GetAsync(path);
        var text = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(status, text);
        JsonSerializer.Deserialize<JsonElement>(text).GetProperty("code").GetString().Should().Be(code);
    }

    /// <summary>A business the owner fills through the API, approved and given a picture by the operator's hand (SQL until M-8).</summary>
    private async Task<(string Path, Guid Id, string Slug)> ListedBusinessAsync(
        MigratedDatabase db, HttpClient client, string owner, string name, string[] trades, string[] cities, string? about, bool prices)
    {
        var (path, id) = await BusinessAsync(client, owner, name);
        await db.AsMasterAsync("INSERT INTO marketplace.businesses (organization_id, verification_status, created_at, updated_at) VALUES ($1, 'approved', now(), now())", id);
        var picture = Guid.CreateVersion7();
        await db.AsMasterAsync(
            "INSERT INTO media.media_objects (organization_id, id, purpose, owner_id, status, content_type, declared_bytes, created_by, created_at, updated_at) VALUES ($1, $2, 'studio_cover', $1, 'ready', 'image/webp', 100, $1, now(), now())",
            id,
            picture);
        await db.AsMasterAsync("INSERT INTO marketplace.business_pictures (organization_id, media_id, position) VALUES ($1, $2, 0)", id, picture);
        if (about is not null || prices)
        {
            await SendAsync(client, HttpMethod.Put, $"{path}/business/page", Customer(owner), new
            {
                about,
                priceLines = prices ? new object[] { new { label = "ביקור טכנאי", priceFromIls = 250 }, new { label = "התקנה", priceFromIls = 900, priceToIls = 1500 } } : []
            });
        }

        await SendAsync(client, HttpMethod.Put, $"{path}/business/trades", Customer(owner), new { tradeIds = trades });
        var page = await SendAsync(client, HttpMethod.Put, $"{path}/business/cities", Customer(owner), new { cityIds = cities });
        page.GetProperty("listing").GetProperty("listed").GetBoolean().Should().BeTrue();
        return (path, id, page.GetProperty("slug").GetString()!);
    }

    private async Task<(string Path, Guid Id)> BusinessAsync(HttpClient client, string owner, string displayName)
    {
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer(owner));
        var created = await SendAsync(client, HttpMethod.Post, "/api/v1/organizations", Customer(owner), new { displayName, slug = $"biz-{Guid.NewGuid():N}"[..20] }, HttpStatusCode.Created);
        var id = created.GetProperty("id").GetGuid();
        return ($"/api/v1/organizations/{id}", id);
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
