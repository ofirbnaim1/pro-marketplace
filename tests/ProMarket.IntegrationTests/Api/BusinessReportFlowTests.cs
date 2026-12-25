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
using ProMarket.Platform.Modules.Marketplace.Domain;
using Xunit;

namespace ProMarket.IntegrationTests.Api;

/// <summary>
/// Page statistics and the monthly report (GROW-1, migration 0170) through the real API host and a migrated PostgreSQL
/// 18: the anonymous beacon counts only published businesses and keeps nothing about the visitor, the owner's report
/// compares a month with the one before it from the inquiries and reviews, a plan without `report.monthly` and a
/// non-owner are refused, and the notice on the 1st reaches each owner once per month. Fictional data only.
/// </summary>
public sealed class BusinessReportFlowTests(PostgresFixture postgres) : IClassFixture<PostgresFixture>, IDisposable
{
    private const string CustomerIssuer = "https://cognito-idp.eu-central-1.amazonaws.com/eu-central-1_Customers";
    private const string AirConditioning = "00000000-0000-7000-8000-00000000c001";
    private const string Raanana = "00000000-0000-7000-8000-00000000d001";
    private const string Herzliya = "00000000-0000-7000-8000-00000000d004";

    private readonly RSA rsa = RSA.Create(2048);

    public void Dispose() => rsa.Dispose();

    [Fact]
    public async Task TheBeacon_CountsAPublishedPage_AndNothingAboutTheVisitor()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (_, businessId, slug) = await PublishedBusinessAsync(db, client, "owner", "מיזוג השרון");
        var (_, draftId, draftSlug) = await BusinessWithPageAsync(client, "draft-owner", "עסק שלא פורסם");

        // Anonymous, no body, 204 each time; a view is the default event.
        (await RawAsync(client, HttpMethod.Post, $"/api/v1/public/businesses/{slug}/view", null)).StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await RawAsync(client, HttpMethod.Post, $"/api/v1/public/businesses/{slug}/view?event=view", null)).StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await RawAsync(client, HttpMethod.Post, $"/api/v1/public/businesses/{slug}/view?event=contact", null)).StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await RawAsync(client, HttpMethod.Post, $"/api/v1/public/businesses/{slug}/view?event=junk", null)).StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await db.AsMasterAsync("SELECT page_views::text || '/' || contact_starts::text FROM marketplace.business_stats_daily WHERE organization_id = $1", businessId))
            .Should().Be("3/1");
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.business_stats_daily WHERE organization_id = $1", businessId)).Should().Be(1L, "one row a day");

        // A page nobody can see, and a slug nobody has, answer the same 204 and count nothing.
        (await RawAsync(client, HttpMethod.Post, $"/api/v1/public/businesses/{draftSlug}/view", null)).StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await RawAsync(client, HttpMethod.Post, "/api/v1/public/businesses/no-such-business/view", null)).StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.business_stats_daily WHERE organization_id = $1", draftId)).Should().Be(0L);

        // The table holds counters only: no address, user agent, cookie or account.
        (await db.AsMasterAsync("SELECT string_agg(column_name, ',' ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema = 'marketplace' AND table_name = 'business_stats_daily'"))
            .Should().Be("organization_id,day,page_views,contact_starts");
    }

    [Fact]
    public async Task TheReport_ComparesAMonthWithTheOneBefore_AndRefusesWhatItShould()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (business, businessId, slug) = await PublishedBusinessAsync(db, client, "owner", "מיזוג השרון");
        await JoinByInvitationAsync(client, business, "owner", "dana", "staff");
        var thisMonth = BusinessReportRules.Current(IsraelCalendar.Today(DateTimeOffset.UtcNow));
        var month = thisMonth.Previous;
        var before = month.Previous;

        // Three inquiries in the month (answered after 30 and 90 minutes, one never; one marked won), one the month before.
        // A customer may write to one business twice a week, so each inquiry has its own customer.
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("noa"));
        var ids = new List<string>();
        for (var i = 0; i < 4; i++)
        {
            await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer($"cust{i}"));
            await SendAsync(client, HttpMethod.Patch, "/api/v1/me", Customer($"cust{i}"), new { displayName = $"לקוח {i}" });
            ids.Add((await SendAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Customer($"cust{i}"), Draft(slug), HttpStatusCode.Created)).GetProperty("id").GetString()!);
        }

        static string At(ReportMonth m, int day, int hour) => $"{m.Start.AddDays(day):yyyy-MM-dd}T{hour:00}:00:00Z";
        await SetInquiryAsync(db, ids[0], At(month, 2, 8), 30, "won", At(month, 5, 9));
        await SetInquiryAsync(db, ids[1], At(month, 3, 8), 90, "contacted", null);
        await SetInquiryAsync(db, ids[2], At(month, 4, 8), null, "new", null);
        await SetInquiryAsync(db, ids[3], At(before, 4, 8), 10, "lost", null);

        // Stats on both months, and one published review in the month (5, 4, 5, 5 = 4.75).
        await db.AsMasterAsync("INSERT INTO marketplace.business_stats_daily (organization_id, day, page_views, contact_starts) VALUES ($1, $2, 40, 5), ($1, $3, 2, 0), ($1, $4, 10, 1)", businessId, month.Start, month.Next.AddDays(-1), before.Start.AddDays(3));
        await SeedReviewAsync(db, businessId, At(month, 6, 12), 5, 4, 5, 5);

        var report = await SendAsync(client, HttpMethod.Get, $"{business}/business/report?month={month.Key}", Customer("owner"));
        report.GetProperty("month").GetString().Should().Be(month.Key);
        report.GetProperty("previousMonth").GetString().Should().Be(before.Key);
        var current = report.GetProperty("current");
        current.GetProperty("pageViews").GetInt32().Should().Be(42);
        current.GetProperty("contactStarts").GetInt32().Should().Be(5);
        current.GetProperty("inquiries").GetInt32().Should().Be(3);
        current.GetProperty("inquiriesWon").GetInt32().Should().Be(1);
        current.GetProperty("firstReplyMinutes").GetInt32().Should().Be(60, "the median of 30 and 90");
        current.GetProperty("newReviews").GetInt32().Should().Be(1);
        current.GetProperty("ratingAverage").GetDecimal().Should().Be(4.75m);
        var previous = report.GetProperty("previous");
        previous.GetProperty("pageViews").GetInt32().Should().Be(10);
        previous.GetProperty("inquiries").GetInt32().Should().Be(1);
        previous.GetProperty("inquiriesWon").GetInt32().Should().Be(0);
        previous.GetProperty("firstReplyMinutes").GetInt32().Should().Be(10);
        previous.GetProperty("newReviews").GetInt32().Should().Be(0);
        previous.GetProperty("ratingAverage").ValueKind.Should().Be(JsonValueKind.Null);
        report.GetProperty("overall").GetProperty("count").GetInt32().Should().Be(1);

        // No month: this month so far, with last month beside it.
        var now = await SendAsync(client, HttpMethod.Get, $"{business}/business/report", Customer("owner"));
        now.GetProperty("month").GetString().Should().Be(thisMonth.Key);
        now.GetProperty("previous").GetProperty("inquiries").GetInt32().Should().Be(3);

        // A wrong month, a member without the page permission, a stranger and a plan without the report.
        await ProblemAsync(client, HttpMethod.Get, $"{business}/business/report?month=2999-01", Customer("owner"), null, HttpStatusCode.BadRequest, "report.month_invalid");
        await ProblemAsync(client, HttpMethod.Get, $"{business}/business/report?month=soon", Customer("owner"), null, HttpStatusCode.BadRequest, "report.month_invalid");
        (await RawAsync(client, HttpMethod.Get, $"{business}/business/report", Customer("dana"))).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await RawAsync(client, HttpMethod.Get, $"{business}/business/report", Customer("noa"))).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await RawAsync(client, HttpMethod.Get, $"{business}/business/report", null)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        await db.AsMasterAsync("INSERT INTO billing.entitlement_overrides (organization_id, key, value, reason, created_by_operator, created_at) VALUES ($1, 'report.monthly', 'false', 'test', gen_random_uuid(), now())", businessId);
        await ProblemAsync(client, HttpMethod.Get, $"{business}/business/report", Customer("owner"), null, HttpStatusCode.Forbidden, "entitlement.not_included");
    }

    [Fact]
    public async Task TheNoticeOnThe1st_ReachesEachOwnerOncePerMonth()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (business, businessId, slug) = await PublishedBusinessAsync(db, client, "owner", "מיזוג השרון");
        await JoinByInvitationAsync(client, business, "owner", "dana", "staff");
        (await RawAsync(client, HttpMethod.Post, $"/api/v1/public/businesses/{slug}/view", null)).StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await RawAsync(client, HttpMethod.Post, $"/api/v1/public/businesses/{slug}/view", null)).StatusCode.Should().Be(HttpStatusCode.NoContent);

        // The first of next month, in Israel: the report is for the month the beacon just counted in.
        var today = IsraelCalendar.Today(DateTimeOffset.UtcNow);
        var first = BusinessReportRules.Current(today).Next;
        var onThe1st = new FixedClock(new DateTimeOffset(first.Year, first.Month, first.Day, 10, 0, 0, TimeSpan.Zero));
        var count = "SELECT count(*) FROM notifications.inbox_items WHERE organization_id = $1 AND kind = 'report.monthly'";

        (await MonthlyReportNotices.SendDueAsync(db, new FixedClock(onThe1st.GetUtcNow().AddDays(-1)), CancellationToken.None)).Should().Be(0, "only the 1st and the days after it");
        (await MonthlyReportNotices.SendDueAsync(db, onThe1st, CancellationToken.None)).Should().Be(1, "the one owner, not the staff member");
        (await MonthlyReportNotices.SendDueAsync(db, onThe1st, CancellationToken.None)).Should().Be(0, "a rerun on the same day");
        (await MonthlyReportNotices.SendDueAsync(db, new FixedClock(onThe1st.GetUtcNow().AddDays(1)), CancellationToken.None)).Should().Be(0, "the catch-up day finds it sent");
        (await db.AsMasterAsync(count, businessId)).Should().Be(1L);
        (await db.AsMasterAsync("SELECT title FROM notifications.inbox_items WHERE organization_id = $1 AND kind = 'report.monthly'", businessId)).Should().Be("הדוח החודשי שלך מוכן");
        var body = ((string?)await db.AsMasterAsync("SELECT body FROM notifications.inbox_items WHERE organization_id = $1 AND kind = 'report.monthly'", businessId)) ?? "";
        body.Should().Contain("2 צפיות בעמוד העסק").And.Contain("0 פניות");
        (await db.AsMasterAsync("SELECT count(*) FROM notifications.inbox_items i JOIN people.people p ON p.organization_id = i.organization_id AND p.id = i.person_id JOIN organizations.memberships m ON m.id = p.membership_id WHERE i.organization_id = $1 AND i.kind = 'report.monthly' AND m.role = 'owner'", businessId))
            .Should().Be(1L);

        // Four days into the month is too late to start; the next month's 1st sends again.
        (await MonthlyReportNotices.SendDueAsync(db, new FixedClock(onThe1st.GetUtcNow().AddDays(3)), CancellationToken.None)).Should().Be(0);
        (await MonthlyReportNotices.SendDueAsync(db, new FixedClock(onThe1st.GetUtcNow().AddMonths(1)), CancellationToken.None)).Should().Be(1);
        (await db.AsMasterAsync(count, businessId)).Should().Be(2L);
    }

    private static async Task SetInquiryAsync(MigratedDatabase db, string id, string createdAt, int? replyAfterMinutes, string status, string? doneAt) =>
        await db.AsMasterAsync(
            $"UPDATE marketplace.inquiries SET created_at = '{createdAt}'::timestamptz, first_reply_at = {(replyAfterMinutes is { } m ? $"'{createdAt}'::timestamptz + interval '{m} minutes'" : "NULL")}, status = '{status}', done_at = {(doneAt is null ? "NULL" : $"'{doneAt}'::timestamptz")} WHERE id = $1",
            Guid.Parse(id));

    private static async Task SeedReviewAsync(MigratedDatabase db, Guid organizationId, string createdAt, int quality, int price, int time, int attitude)
    {
        var request = Guid.CreateVersion7();
        await db.AsMasterAsync(
            "INSERT INTO marketplace.review_requests (organization_id, id, source, token_hash, phone_hash, phone_last4, sent_at, expires_at) VALUES ($1, $2, 'review_request', decode(md5($2::text), 'hex'), '\x01', '1234', now(), now() + interval '30 days')",
            organizationId,
            request);
        await db.AsMasterAsync(
            $"INSERT INTO marketplace.reviews (organization_id, id, reviewer_name, source, request_id, score_quality, score_price, score_time, score_attitude, created_at, created_on, updated_at) VALUES ($1, $2, 'דנה כ׳', 'review_request', $3, {quality}, {price}, {time}, {attitude}, '{createdAt}'::timestamptz, '{createdAt[..10]}'::date, now())",
            organizationId,
            Guid.CreateVersion7(),
            request);
    }

    private static object Draft(string slug, string? description = null, string urgency = "this_week", string trade = AirConditioning, string city = Raanana) => new
    {
        businessSlug = slug,
        tradeId = trade,
        cityId = city,
        description = description ?? "המזגן בסלון מטפטף מים כבר יומיים",
        urgency,
        preferredTime = "בוקר",
        neighbourhood = "מרכז העיר"
    };

    private async Task<(string Path, Guid Id, string Slug)> BusinessWithPageAsync(HttpClient client, string owner, string displayName)
    {
        var (business, id) = await BusinessAsync(client, owner, displayName);
        await SendAsync(client, HttpMethod.Put, $"{business}/business/page", Customer(owner), new { about = "מתקינים ומתקנים מזגנים" });
        await SendAsync(client, HttpMethod.Put, $"{business}/business/trades", Customer(owner), new { tradeIds = new[] { AirConditioning } });
        var page = await SendAsync(client, HttpMethod.Put, $"{business}/business/cities", Customer(owner), new { cityIds = new[] { Raanana } });
        return (business, id, page.GetProperty("slug").GetString()!);
    }

    private async Task<(string Path, Guid Id, string Slug)> PublishedBusinessAsync(MigratedDatabase db, HttpClient client, string owner, string displayName)
    {
        var (business, id, slug) = await BusinessWithPageAsync(client, owner, displayName);
        await db.AsMasterAsync("UPDATE marketplace.businesses SET verification_status = 'approved' WHERE organization_id = $1", id);
        var picture = Guid.CreateVersion7();
        await db.AsMasterAsync(
            "INSERT INTO media.media_objects (organization_id, id, purpose, owner_id, status, content_type, declared_bytes, created_by, created_at, updated_at) VALUES ($1, $2, 'studio_cover', $1, 'ready', 'image/webp', 100, $1, now(), now())",
            id,
            picture);
        await db.AsMasterAsync("INSERT INTO marketplace.business_pictures (organization_id, media_id, position) VALUES ($1, $2, 0)", id, picture);
        var listed = await SendAsync(client, HttpMethod.Put, $"{business}/business/cities", Customer(owner), new { cityIds = new[] { Raanana, Herzliya } });
        listed.GetProperty("listing").GetProperty("listed").GetBoolean().Should().BeTrue();
        await SendAsync(client, HttpMethod.Put, $"{business}/business/cities", Customer(owner), new { cityIds = new[] { Raanana } });
        return (business, id, slug);
    }

    private static async Task ProblemAsync(HttpClient client, HttpMethod method, string path, string token, object? body, HttpStatusCode status, string code)
    {
        var response = await RawAsync(client, method, path, token, body);
        var text = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(status, text);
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
