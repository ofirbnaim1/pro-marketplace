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
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Marketplace.Application;
using Xunit;

namespace ProMarket.IntegrationTests.Api;

/// <summary>
/// Three competitor gaps through the real API host and PostgreSQL 18 (migration 0190): the business's contact phone and
/// its anonymous click counter (task CONTACT-1), weekly hours, "open now" and emergency service in the directory and on
/// the page (task HOURS-1), and a customer's favorites with their export, erasure and row-level security (task FAV-1).
/// The clock is fixed at Wednesday 10:00 in Jerusalem. Fictional businesses only.
/// </summary>
public sealed class ContactHoursFavoritesFlowTests(PostgresFixture postgres) : IClassFixture<PostgresFixture>, IDisposable
{
    private const string CustomerIssuer = "https://cognito-idp.eu-central-1.amazonaws.com/eu-central-1_Customers";
    private const string AirConditioning = "00000000-0000-7000-8000-00000000c001";
    private const string Raanana = "00000000-0000-7000-8000-00000000d001";

    /// <summary>Wednesday 2026-12-23 08:00 UTC = 10:00 in Jerusalem (weekday 3, minute 600).</summary>
    private static readonly DateTimeOffset Wednesday10Jerusalem = new(2026, 12, 23, 8, 0, 0, TimeSpan.Zero);

    private readonly RSA rsa = RSA.Create(2048);

    public void Dispose() => rsa.Dispose();

    [Fact]
    public async Task ContactPhone_IsValidated_ShownOnlyWhenSwitchedOn_AndClicksAreCountedAnonymously()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var a = await ListedBusinessAsync(db, client, "owner-a", "מיזוג אלון");
        await JoinByInvitationAsync(client, a.Path, "owner-a", "dana", "admin");
        var publicPath = $"/api/v1/public/businesses/{a.Slug}";

        // 1. Nothing is shown by default, and the owner's view starts empty.
        var contact = await SendAsync(client, HttpMethod.Get, $"{a.Path}/business/contact", Customer("owner-a"));
        contact.GetProperty("phone").ValueKind.Should().Be(JsonValueKind.Null);
        contact.GetProperty("showPhone").GetBoolean().Should().BeFalse();
        (await SendAsync(client, HttpMethod.Get, publicPath, null!)).GetProperty("phone").ValueKind.Should().Be(JsonValueKind.Null);

        // 2. Validation: a foreign or malformed number, showing without a number, a missing switch; only the owner edits.
        await ProblemAsync(client, HttpMethod.Put, $"{a.Path}/business/contact", Customer("owner-a"), new { phone = "+1 415 555 2671", showPhone = false }, "contact.phone_invalid");
        await ProblemAsync(client, HttpMethod.Put, $"{a.Path}/business/contact", Customer("owner-a"), new { phone = "", showPhone = true }, "contact.phone_required");
        await ProblemAsync(client, HttpMethod.Put, $"{a.Path}/business/contact", Customer("owner-a"), new { phone = "050-2345678" }, "contact.show_required");
        (await RawAsync(client, HttpMethod.Put, $"{a.Path}/business/contact", Customer("dana"), new { phone = "050-2345678", showPhone = true })).StatusCode.Should().Be(HttpStatusCode.Forbidden);

        // 3. A saved number is E.164; with the switch off the public page and the click counter ignore it.
        contact = await SendAsync(client, HttpMethod.Put, $"{a.Path}/business/contact", Customer("owner-a"), new { phone = "050-234 5678", showPhone = false });
        contact.GetProperty("phone").GetString().Should().Be("+972502345678");
        (await SendAsync(client, HttpMethod.Get, publicPath, null!)).GetProperty("phone").ValueKind.Should().Be(JsonValueKind.Null);
        (await RawAsync(client, HttpMethod.Post, $"{publicPath}/contact-events", null, new { kind = "call" })).StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.contact_events")).Should().Be(0L, "a business that does not show its phone counts nothing");

        // 4. Switched on, the page carries the number and each tap is a row of kind and time only.
        await SendAsync(client, HttpMethod.Put, $"{a.Path}/business/contact", Customer("owner-a"), new { phone = "0502345678", showPhone = true });
        (await SendAsync(client, HttpMethod.Get, publicPath, null!)).GetProperty("phone").GetString().Should().Be("+972502345678");
        (await RawAsync(client, HttpMethod.Post, $"{publicPath}/contact-events", null, new { kind = "call" })).StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await RawAsync(client, HttpMethod.Post, $"{publicPath}/contact-events", null, new { kind = "call" })).StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await RawAsync(client, HttpMethod.Post, $"{publicPath}/contact-events", null, new { kind = "whatsapp" })).StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await RawAsync(client, HttpMethod.Post, $"{publicPath}/contact-events", null, new { kind = "sms" })).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await RawAsync(client, HttpMethod.Post, "/api/v1/public/businesses/no-such-business/contact-events", null, new { kind = "call" })).StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.contact_events")).Should().Be(3L);
        (await db.AsMasterAsync("SELECT count(*) FROM information_schema.columns WHERE table_schema = 'marketplace' AND table_name = 'contact_events'"))
            .Should().Be(4L, "organization, id, kind and time: no address, no account");
        var counted = (await SendAsync(client, HttpMethod.Get, $"{a.Path}/business/contact", Customer("owner-a"))).GetProperty("last30Days");
        counted.GetProperty("calls").GetInt32().Should().Be(2);
        counted.GetProperty("whatsApp").GetInt32().Should().Be(1);

        // 5. A click is not an inquiry: no inquiry exists, and the lead rules (R-7) see none.
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.inquiries")).Should().Be(0L);

        // 6. Removing the number turns the switch off with it (the schema holds the same rule).
        await ProblemAsync(client, HttpMethod.Put, $"{a.Path}/business/contact", Customer("owner-a"), new { phone = "  ", showPhone = true }, "contact.phone_required");
        var cleared = await SendAsync(client, HttpMethod.Put, $"{a.Path}/business/contact", Customer("owner-a"), new { phone = "", showPhone = false });
        cleared.GetProperty("phone").ValueKind.Should().Be(JsonValueKind.Null);
        (await SendAsync(client, HttpMethod.Get, publicPath, null!)).GetProperty("phone").ValueKind.Should().Be(JsonValueKind.Null);
        (await db.AsMasterAsync("SELECT count(*) FROM audit.audit_events WHERE action = 'business.contact.updated' AND data::text LIKE '%972%'")).Should().Be(0L, "the audit entry names fields, never the number");

        // 7. The retention job deletes clicks older than 13 months and keeps the rest.
        await db.AsMasterAsync("UPDATE marketplace.contact_events SET occurred_at = $2 WHERE organization_id = $1 AND kind = 'whatsapp'", a.Id, Wednesday10Jerusalem.AddDays(-401));
        await new ProMarket.Platform.Modules.Privacy.Application.PrivacyRetentionJob(db, new FixedClock(Wednesday10Jerusalem), ProMarket.Platform.Modules.Privacy.Application.PrivacyRetentionPolicy.Default)
            .RunAsync(CancellationToken.None);
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.contact_events")).Should().Be(2L);
    }

    [Fact]
    public async Task Hours_AreValidated_ComputeOpenNowInJerusalem_AndFilterTheDirectory()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var open = await ListedBusinessAsync(db, client, "owner-open", "פתוח תמיד");
        var closed = await ListedBusinessAsync(db, client, "owner-closed", "סגור היום");
        var emergency = await ListedBusinessAsync(db, client, "owner-emergency", "חירום מיזוג");
        var unknown = await ListedBusinessAsync(db, client, "owner-unknown", "בלי שעות");

        // 1. Validation and the permission.
        await ProblemAsync(client, HttpMethod.Put, $"{open.Path}/business/hours", Customer("owner-open"), new { emergency = false, days = new[] { new { weekday = 3, ranges = new[] { new { opens = "12:00", closes = "08:00" } } } } }, "hours.range_invalid");
        await ProblemAsync(client, HttpMethod.Put, $"{open.Path}/business/hours", Customer("owner-open"), new { days = Array.Empty<object>() }, "hours.emergency_required");
        var empty = await SendAsync(client, HttpMethod.Get, $"{open.Path}/business/hours", Customer("owner-open"));
        empty.GetProperty("days").GetArrayLength().Should().Be(7);
        empty.GetProperty("emergency").GetBoolean().Should().BeFalse();

        // 2. Hours every day, 08:00 to 17:00 (open now: Wednesday 10:00); another business is closed on Wednesday only.
        static object Week(int? closedDay = null) => Enumerable.Range(0, 7).Where(d => d != closedDay).Select(d => new { weekday = d, ranges = new[] { new { opens = "08:00", closes = "17:00" } } }).ToArray();
        var saved = await SendAsync(client, HttpMethod.Put, $"{open.Path}/business/hours", Customer("owner-open"), new { emergency = false, days = Week() });
        saved.GetProperty("days")[3].GetProperty("ranges")[0].GetProperty("opens").GetString().Should().Be("08:00");
        await SendAsync(client, HttpMethod.Put, $"{closed.Path}/business/hours", Customer("owner-closed"), new { emergency = false, days = Week(closedDay: 3) });
        await SendAsync(client, HttpMethod.Put, $"{emergency.Path}/business/hours", Customer("owner-emergency"), new { emergency = true, days = Array.Empty<object>() });
        (await RawAsync(client, HttpMethod.Put, $"{open.Path}/business/hours", Customer("owner-closed"), new { emergency = false, days = Week() })).StatusCode.Should().Be(HttpStatusCode.NotFound, "another business's console");

        // 3. The directory badges: open, closed, unknown (no hours entered), and the emergency flag.
        var all = await SearchAsync(client, "/api/v1/public/directory");
        Entry(all, open.Slug).GetProperty("openNow").GetBoolean().Should().BeTrue();
        Entry(all, closed.Slug).GetProperty("openNow").GetBoolean().Should().BeFalse();
        Entry(all, emergency.Slug).GetProperty("openNow").ValueKind.Should().Be(JsonValueKind.Null, "no hours means unknown, and the emergency flag does not make it open");
        Entry(all, unknown.Slug).GetProperty("openNow").ValueKind.Should().Be(JsonValueKind.Null);
        Entry(all, emergency.Slug).GetProperty("emergency").GetBoolean().Should().BeTrue();
        Entry(all, open.Slug).GetProperty("emergency").GetBoolean().Should().BeFalse();

        // 4. The filters.
        Slugs(await SearchAsync(client, "/api/v1/public/directory?openNow=true")).Should().Equal(open.Slug);
        Slugs(await SearchAsync(client, "/api/v1/public/directory?emergency=true")).Should().Equal(emergency.Slug);
        Slugs(await SearchAsync(client, "/api/v1/public/directory?openNow=true&emergency=true")).Should().BeEmpty();
        Slugs(await SearchAsync(client, "/api/v1/public/directory?openNow=false")).Should().HaveCount(4);
        Slugs(await SearchAsync(client, "/api/v1/public/directory?trade=mizug-avir&city=raanana&openNow=true")).Should().Equal(open.Slug);

        // 5. A range ends exclusive: at 17:00 sharp the business is closed (an evening clock).
        await using var evening = Factory(db, new DateTimeOffset(2026, 12, 23, 15, 0, 0, TimeSpan.Zero));
        Slugs(await SearchAsync(evening.CreateClient(), "/api/v1/public/directory?openNow=true")).Should().BeEmpty();

        // 6. The public page carries the hours and the emergency flag; none entered means null.
        var page = await SendAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{open.Slug}", null!);
        page.GetProperty("hours").GetArrayLength().Should().Be(7);
        page.GetProperty("emergency").GetBoolean().Should().BeFalse();
        (await SendAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{unknown.Slug}", null!)).GetProperty("hours").ValueKind.Should().Be(JsonValueKind.Null);
        (await SendAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{emergency.Slug}", null!)).GetProperty("emergency").GetBoolean().Should().BeTrue();

        // 7. The emergency flag lives in the directory row and follows the owner's change in the same transaction; the rebuild keeps it.
        (await db.AsMasterAsync("SELECT emergency FROM marketplace.directory_entries WHERE organization_id = $1", emergency.Id)).Should().Be(true);
        await DirectoryIndex.RebuildAsync(db, TimeProvider.System, CancellationToken.None);
        (await db.AsMasterAsync("SELECT emergency FROM marketplace.directory_entries WHERE organization_id = $1", emergency.Id)).Should().Be(true);
        await SendAsync(client, HttpMethod.Put, $"{emergency.Path}/business/hours", Customer("owner-emergency"), new { emergency = false, days = Array.Empty<object>() });
        (await db.AsMasterAsync("SELECT emergency FROM marketplace.directory_entries WHERE organization_id = $1", emergency.Id)).Should().Be(false);

        // 8. Row-level security: a tenant sees only its own ranges.
        await using var unitOfWork = await UnitOfWork.BeginAsync(db, DatabaseRole.Application, null, closed.Id, CancellationToken.None);
        await using var count = unitOfWork.Command("SELECT count(*) FROM marketplace.business_hours");
        (await count.ExecuteScalarAsync()).Should().Be(6L, "the closed-on-Wednesday business has six days of ranges, and nobody else's");
    }

    [Fact]
    public async Task Favorites_AreTheAccountsOwn_AppearInTheExport_AndGoWithTheAccount()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var a = await ListedBusinessAsync(db, client, "owner-a", "מיזוג אלון");
        var b = await ListedBusinessAsync(db, client, "owner-b", "ברק מיזוג");
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("noa"));
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("lior"));

        // 1. Sign-in is required.
        (await RawAsync(client, HttpMethod.Put, $"/api/v1/me/favorites/{a.Slug}", null)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        (await RawAsync(client, HttpMethod.Get, "/api/v1/me/favorites", null)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);

        // 2. Saving is idempotent, newest first, and only for a published business.
        (await RawAsync(client, HttpMethod.Put, "/api/v1/me/favorites/no-such-business", Customer("noa"))).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await RawAsync(client, HttpMethod.Put, $"/api/v1/me/favorites/{a.Slug}", Customer("noa"))).StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await RawAsync(client, HttpMethod.Put, $"/api/v1/me/favorites/{a.Slug}", Customer("noa"))).StatusCode.Should().Be(HttpStatusCode.NoContent);
        await db.AsMasterAsync("UPDATE marketplace.favorites SET created_at = created_at - interval '1 day'");
        (await RawAsync(client, HttpMethod.Put, $"/api/v1/me/favorites/{b.Slug}", Customer("noa"))).StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.favorites")).Should().Be(2L);
        var slugs = await SendAsync(client, HttpMethod.Get, "/api/v1/me/favorites/slugs", Customer("noa"));
        slugs.GetProperty("items").EnumerateArray().Select(s => s.GetString()).Should().Equal(b.Slug, a.Slug);
        var list = await SendAsync(client, HttpMethod.Get, "/api/v1/me/favorites", Customer("noa"));
        list.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("slug").GetString()).Should().Equal(b.Slug, a.Slug);
        list.GetProperty("items")[0].GetProperty("trades").GetArrayLength().Should().BeGreaterThan(0);

        // 3. The list is the account's own: another customer sees nothing, and the rows fail closed in the database.
        (await SendAsync(client, HttpMethod.Get, "/api/v1/me/favorites/slugs", Customer("lior"))).GetProperty("items").GetArrayLength().Should().Be(0);
        var noaId = (Guid)(await db.AsMasterAsync("SELECT id FROM identity.user_accounts WHERE email = 'noa@example.com'"))!;
        var liorId = (Guid)(await db.AsMasterAsync("SELECT id FROM identity.user_accounts WHERE email = 'lior@example.com'"))!;
        await using (var asNoa = await UnitOfWork.BeginAsync(db, DatabaseRole.Application, noaId, null, CancellationToken.None))
        {
            await using var seen = asNoa.Command("SELECT count(*) FROM marketplace.favorites");
            (await seen.ExecuteScalarAsync()).Should().Be(2L);
            await using var forge = asNoa.Command("INSERT INTO marketplace.favorites (user_account_id, organization_id, created_at) VALUES ($1, $2, now())", liorId, a.Id);
            var write = async () => await forge.ExecuteNonQueryAsync();
            (await write.Should().ThrowAsync<Npgsql.PostgresException>()).Which.SqlState.Should().Be("42501");
        }

        await using (var asLior = await UnitOfWork.BeginAsync(db, DatabaseRole.Application, liorId, null, CancellationToken.None))
        {
            await using var seen = asLior.Command("SELECT count(*) FROM marketplace.favorites");
            (await seen.ExecuteScalarAsync()).Should().Be(0L);
        }

        await using (var nobody = await UnitOfWork.BeginAsync(db, DatabaseRole.Application, null, null, CancellationToken.None))
        {
            await using var seen = nobody.Command("SELECT count(*) FROM marketplace.favorites");
            (await seen.ExecuteScalarAsync()).Should().Be(0L, "no account fails closed");
        }

        // 4. A business that left the directory is not listed but stays saved (and can be removed).
        await db.AsMasterAsync("UPDATE marketplace.businesses SET verification_status = 'suspended' WHERE organization_id = $1", a.Id);
        (await SendAsync(client, HttpMethod.Get, "/api/v1/me/favorites", Customer("noa"))).GetProperty("items").EnumerateArray()
            .Select(i => i.GetProperty("slug").GetString()).Should().Equal(b.Slug);
        (await RawAsync(client, HttpMethod.Put, $"/api/v1/me/favorites/{a.Slug}", Customer("lior"))).StatusCode.Should().Be(HttpStatusCode.NotFound, "a suspended business cannot be newly saved");
        (await SendAsync(client, HttpMethod.Get, "/api/v1/me/favorites/slugs", Customer("noa"))).GetProperty("items").GetArrayLength().Should().Be(2);
        await db.AsMasterAsync("UPDATE marketplace.businesses SET verification_status = 'approved' WHERE organization_id = $1", a.Id);

        // 5. The export holds the favorites with the businesses' names.
        var export = await SendAsync(client, HttpMethod.Get, "/api/v1/me/export", Customer("noa", recent: true));
        export.GetProperty("favorites").GetArrayLength().Should().Be(2);
        export.GetProperty("businesses").EnumerateArray().Select(x => x.GetProperty("slug").GetString()).Should().Contain([a.Slug, b.Slug]);

        // 6. Removing one is quiet if it is not there; deleting the account removes the rest.
        (await RawAsync(client, HttpMethod.Delete, $"/api/v1/me/favorites/{a.Slug}", Customer("noa"))).StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await RawAsync(client, HttpMethod.Delete, $"/api/v1/me/favorites/{a.Slug}", Customer("noa"))).StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await RawAsync(client, HttpMethod.Delete, "/api/v1/me/favorites/no-such-business", Customer("noa"))).StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.favorites WHERE user_account_id = $1", noaId)).Should().Be(1L);
        await SendAsync(client, HttpMethod.Delete, "/api/v1/me", Customer("noa", recent: true), new { confirmEmail = "noa@example.com" }, HttpStatusCode.NoContent);
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.favorites WHERE user_account_id = $1", noaId)).Should().Be(0L);

        // 7. Removing a business removes it from every list (platform_admin.delete_organization sweeps organization_id).
        (await RawAsync(client, HttpMethod.Put, $"/api/v1/me/favorites/{b.Slug}", Customer("lior"))).StatusCode.Should().Be(HttpStatusCode.NoContent);
        await db.AsMasterAsync("UPDATE organizations.organizations SET status = 'suspended' WHERE id = $1", b.Id);
        await db.AsMasterAsync("SELECT platform_admin.delete_organization($1)", b.Id);
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.favorites")).Should().Be(0L);
    }

    private static JsonElement Entry(JsonElement page, string slug) =>
        page.GetProperty("items").EnumerateArray().Single(i => i.GetProperty("slug").GetString() == slug);

    private static List<string?> Slugs(JsonElement page) =>
        [.. page.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("slug").GetString())];

    private static async Task<JsonElement> SearchAsync(HttpClient client, string path)
    {
        var response = await RawAsync(client, HttpMethod.Get, path, null);
        var text = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(HttpStatusCode.OK, text);
        return JsonSerializer.Deserialize<JsonElement>(text);
    }

    private static async Task ProblemAsync(HttpClient client, HttpMethod method, string path, string token, object body, string code)
    {
        var response = await RawAsync(client, method, path, token, body);
        var text = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(HttpStatusCode.BadRequest, text);
        JsonSerializer.Deserialize<JsonElement>(text).GetProperty("code").GetString().Should().Be(code);
    }

    private async Task JoinByInvitationAsync(HttpClient client, string business, string owner, string subject, string role)
    {
        var invitation = await SendAsync(client, HttpMethod.Post, $"{business}/invitations", Customer(owner), new { email = $"{subject}@example.com", role }, HttpStatusCode.Created);
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer(subject));
        await SendAsync(client, HttpMethod.Post, "/api/v1/invitations/accept", Customer(subject), new { token = invitation.GetProperty("link").GetString()!.Split('#')[^1] });
    }

    /// <summary>A business that is listed: approved, one picture, a trade and a city (rule R-1).</summary>
    private async Task<(string Path, Guid Id, string Slug)> ListedBusinessAsync(MigratedDatabase db, HttpClient client, string owner, string name)
    {
        var (path, id) = await BusinessAsync(client, owner, name);
        await db.AsMasterAsync("INSERT INTO marketplace.businesses (organization_id, verification_status, created_at, updated_at) VALUES ($1, 'approved', now(), now())", id);
        var picture = Guid.CreateVersion7();
        await db.AsMasterAsync(
            "INSERT INTO media.media_objects (organization_id, id, purpose, owner_id, status, content_type, declared_bytes, created_by, created_at, updated_at) VALUES ($1, $2, 'studio_cover', $1, 'ready', 'image/webp', 100, $1, now(), now())",
            id,
            picture);
        await db.AsMasterAsync("INSERT INTO marketplace.business_pictures (organization_id, media_id, position) VALUES ($1, $2, 0)", id, picture);
        await SendAsync(client, HttpMethod.Put, $"{path}/business/trades", Customer(owner), new { tradeIds = new[] { AirConditioning } });
        var page = await SendAsync(client, HttpMethod.Put, $"{path}/business/cities", Customer(owner), new { cityIds = new[] { Raanana } });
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

    private WebApplicationFactory<Program> Factory(MigratedDatabase db, DateTimeOffset? at = null)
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
                services.AddSingleton<TimeProvider>(new FixedClock(at ?? Wednesday10Jerusalem));
            });
        });
    }

    private string Customer(string subject, bool recent = false)
    {
        var now = DateTime.UtcNow;
        return new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = CustomerIssuer,
            Subject = new ClaimsIdentity(
            [
                new Claim("sub", subject), new Claim("username", subject), new Claim("token_use", "access"),
                new Claim("client_id", "customer-client"),
                new Claim("auth_time", (recent ? Wednesday10Jerusalem.AddMinutes(-1) : Wednesday10Jerusalem.AddHours(-1)).ToUnixTimeSeconds().ToString(CultureInfo.InvariantCulture))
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

    private sealed class NoCognitoDeleter : ICognitoUserDeleter
    {
        public Task DeleteAsync(string issuer, string username, CancellationToken cancellationToken) => Task.CompletedTask;
    }

    private sealed class FixedClock(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }

    private sealed class FakeCognito : ICognitoUserReader
    {
        public Task<CognitoUser> GetAsync(string issuer, string username, CancellationToken cancellationToken) =>
            Task.FromResult(new CognitoUser($"{username}@example.com", true));
    }
}
