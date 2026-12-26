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
using ProMarket.Platform.Modules.Marketplace.Application;
using ProMarket.Platform.Modules.Notifications.Application;
using ProMarket.Platform.Modules.Notifications.Infrastructure;
using Xunit;

namespace ProMarket.IntegrationTests.Api;

/// <summary>
/// Inquiries and their chat (docs/56 section 1, task M-5) through the real API host and a migrated PostgreSQL 18: a
/// customer contacts one published business, both sides write, read receipts and unread counts, statuses, the
/// notifications to the staff and to the customer, the abuse limits, and isolation between businesses and between
/// customers, at the API and in row-level security. Fictional businesses and people only.
/// </summary>
public sealed partial class InquiryFlowTests(PostgresFixture postgres) : IClassFixture<PostgresFixture>, IDisposable
{
    private const string CustomerIssuer = "https://cognito-idp.eu-central-1.amazonaws.com/eu-central-1_Customers";
    private const string AirConditioning = "00000000-0000-7000-8000-00000000c001";
    private const string Plumbing = "00000000-0000-7000-8000-00000000c002";
    private const string Raanana = "00000000-0000-7000-8000-00000000d001";
    private const string Herzliya = "00000000-0000-7000-8000-00000000d004";

    private readonly RSA rsa = RSA.Create(2048);

    public void Dispose() => rsa.Dispose();

    [Fact]
    public async Task ACustomerAndABusiness_Talk_WithReadReceiptsStatusesAndNotifications()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (business, businessId, slug) = await PublishedBusinessAsync(db, client, "owner", "מיזוג השרון");
        await JoinByInvitationAsync(client, business, "owner", "dana", "staff");
        await JoinByInvitationAsync(client, business, "owner", "gil", "client");
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("noa"));

        // 1. The customer sends; the description opens the chat.
        var created = await SendAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Customer("noa"), Draft(slug), HttpStatusCode.Created);
        var id = created.GetProperty("id").GetString()!;
        created.GetProperty("status").GetString().Should().Be("new");
        created.GetProperty("business").GetProperty("displayName").GetString().Should().Be("מיזוג השרון");
        created.GetProperty("customer").ValueKind.Should().Be(JsonValueKind.Null, "the customer is not shown their own contact card");
        created.GetProperty("messages").EnumerateArray().Select(m => m.GetProperty("author").GetString()).Should().Equal("customer");
        created.GetProperty("trade").GetProperty("slug").GetString().Should().Be("mizug-avir");

        // 2. The business's inbox: one unread conversation, one new; the staff were told (owner and staff, not the client).
        var inbox = await SendAsync(client, HttpMethod.Get, $"{business}/inquiries", Customer("dana"));
        inbox.GetProperty("unreadConversations").GetInt32().Should().Be(1);
        inbox.GetProperty("newCount").GetInt32().Should().Be(1);
        var row = inbox.GetProperty("items")[0];
        row.GetProperty("unread").GetInt32().Should().Be(1);
        row.GetProperty("customerName").GetString().Should().NotBeNullOrWhiteSpace();
        row.GetProperty("business").ValueKind.Should().Be(JsonValueKind.Null);
        (await db.AsMasterAsync(
            "SELECT count(*) FROM notifications.inbox_items i JOIN people.people p ON p.organization_id = i.organization_id AND p.id = i.person_id WHERE i.organization_id = $1 AND i.kind = 'inquiry.new' AND p.membership_id IS NOT NULL",
            businessId)).Should().Be(2L, "the owner and the staff member, not the client");
        (await RawAsync(client, HttpMethod.Get, $"{business}/inquiries", Customer("gil"))).StatusCode.Should().Be(HttpStatusCode.Forbidden);

        // 3. Rule R-6: the business sees who wrote.
        var seen = await SendAsync(client, HttpMethod.Get, $"{business}/inquiries/{id}", Customer("owner"));
        seen.GetProperty("customer").GetProperty("email").GetString().Should().Be("noa@example.com");
        seen.GetProperty("description").GetString().Should().Be("המזגן בסלון מטפטף מים כבר יומיים");
        seen.GetProperty("otherSideReadAt").ValueKind.Should().NotBe(JsonValueKind.Null);

        // 4. The business answers: new becomes contacted, the customer has one unread and is notified once.
        await SendAsync(client, HttpMethod.Post, $"{business}/inquiries/{id}/read", Customer("owner"), expected: HttpStatusCode.NoContent);
        await SendAsync(client, HttpMethod.Post, $"{business}/inquiries/{id}/messages", Customer("owner"), new { body = "אפשר להגיע מחר בבוקר" }, HttpStatusCode.Created);
        await SendAsync(client, HttpMethod.Post, $"{business}/inquiries/{id}/messages", Customer("dana"), new { body = "בין 8 ל-10" }, HttpStatusCode.Created);
        var mine = await SendAsync(client, HttpMethod.Get, "/api/v1/me/inquiries", Customer("noa"));
        mine.GetProperty("unreadConversations").GetInt32().Should().Be(1);
        mine.GetProperty("items")[0].GetProperty("unread").GetInt32().Should().Be(2);
        mine.GetProperty("items")[0].GetProperty("status").GetString().Should().Be("contacted");
        mine.GetProperty("items")[0].GetProperty("preview").GetString().Should().Be("בין 8 ל-10");
        mine.GetProperty("items")[0].GetProperty("business").GetProperty("slug").GetString().Should().Be(slug);
        (await db.AsMasterAsync("SELECT count(*) FROM notifications.inbox_items WHERE organization_id = $1 AND kind = 'inquiry.reply'", businessId))
            .Should().Be(1L, "one notice for a burst of answers the customer has not read");
        (await db.AsMasterAsync("SELECT first_reply_at IS NOT NULL FROM marketplace.inquiries WHERE organization_id = $1", businessId)).Should().Be(true);

        // 5. The customer reads and answers; the business's read receipt and unread follow.
        await SendAsync(client, HttpMethod.Post, $"/api/v1/me/inquiries/{id}/read", Customer("noa"), expected: HttpStatusCode.NoContent);
        (await SendAsync(client, HttpMethod.Get, "/api/v1/me/inquiries", Customer("noa"))).GetProperty("unreadConversations").GetInt32().Should().Be(0);
        var asBusiness = await SendAsync(client, HttpMethod.Get, $"{business}/inquiries/{id}", Customer("owner"));
        asBusiness.GetProperty("otherSideReadAt").GetDateTimeOffset().Should().BeAfter(asBusiness.GetProperty("messages")[2].GetProperty("createdAt").GetDateTimeOffset());
        await SendAsync(client, HttpMethod.Post, $"/api/v1/me/inquiries/{id}/messages", Customer("noa"), new { body = "מעולה, תודה" }, HttpStatusCode.Created);
        (await SendAsync(client, HttpMethod.Get, $"{business}/inquiries", Customer("owner"))).GetProperty("unreadConversations").GetInt32().Should().Be(1);
        (await db.AsMasterAsync("SELECT count(*) FROM notifications.inbox_items WHERE organization_id = $1 AND kind = 'inquiry.message'", businessId)).Should().Be(2L);

        // 6. Statuses: the business marks it won; the customer closes it; a closed chat takes no messages until reopened.
        var won = await SendAsync(client, HttpMethod.Put, $"{business}/inquiries/{id}/status", Customer("owner"), new { status = "won" });
        won.GetProperty("status").GetString().Should().Be("won");
        (await db.AsMasterAsync("SELECT done_at IS NOT NULL FROM marketplace.inquiries WHERE organization_id = $1", businessId)).Should().Be(true);
        await ProblemAsync(client, HttpMethod.Put, $"{business}/inquiries/{id}/status", Customer("owner"), new { status = "new" }, HttpStatusCode.BadRequest, "inquiry.status_invalid");
        (await SendAsync(client, HttpMethod.Post, $"/api/v1/me/inquiries/{id}/close", Customer("noa"))).GetProperty("status").GetString().Should().Be("closed");
        await ProblemAsync(client, HttpMethod.Post, $"/api/v1/me/inquiries/{id}/messages", Customer("noa"), new { body = "עוד משהו" }, HttpStatusCode.Conflict, "inquiry.closed");
        await ProblemAsync(client, HttpMethod.Post, $"{business}/inquiries/{id}/messages", Customer("owner"), new { body = "עוד משהו" }, HttpStatusCode.Conflict, "inquiry.closed");
        await SendAsync(client, HttpMethod.Put, $"{business}/inquiries/{id}/status", Customer("owner"), new { status = "quoted" });
        await SendAsync(client, HttpMethod.Post, $"/api/v1/me/inquiries/{id}/messages", Customer("noa"), new { body = "עוד משהו" }, HttpStatusCode.Created);

        // 7. The audit has ids and statuses, never the words.
        var audit = (string)(await db.AsMasterAsync(
            "SELECT string_agg(action || ' ' || data::text, ' | ' ORDER BY occurred_at) FROM audit.audit_events WHERE organization_id = $1 AND action LIKE 'inquiry.%'",
            businessId))!;
        audit.Should().Contain("inquiry.created").And.Contain("inquiry.status.changed").And.Contain(AirConditioning).And.NotContain("מטפטף").And.NotContain("תודה");

        // 8. What reviews (M-8) ask: this customer inquired, another did not.
        var facts = factory.Services.GetRequiredService<IInquiryFacts>();
        var noa = (Guid)(await db.AsMasterAsync("SELECT customer_account_id FROM marketplace.inquiries WHERE organization_id = $1", businessId))!;
        (await facts.HasInquiredAsync(businessId, noa, CancellationToken.None)).Should().BeTrue();
        (await facts.HasInquiredAsync(businessId, Guid.CreateVersion7(), CancellationToken.None)).Should().BeFalse();
    }

    [Fact]
    public async Task ACustomer_KeepsNotificationSwitchesAndDevicesOnTheAccount_WithoutJoiningABusiness()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (business, businessId, slug) = await PublishedBusinessAsync(db, client, "owner", "מיזוג השרון");
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("noa"));
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("dana"));

        // 1. Defaults: both switches on, never saved; a stale version is refused.
        var start = await SendAsync(client, HttpMethod.Get, "/api/v1/me/notification-preferences", Customer("noa"));
        start.GetProperty("inquiryRepliesPush").GetBoolean().Should().BeTrue();
        start.GetProperty("reviewRequestsPush").GetBoolean().Should().BeTrue();
        start.GetProperty("version").GetString().Should().Be("0");
        var saved = await SendAsync(client, HttpMethod.Put, "/api/v1/me/notification-preferences", Customer("noa"), new { inquiryRepliesPush = true, reviewRequestsPush = false }, ifMatch: "\"0\"");
        saved.GetProperty("reviewRequestsPush").GetBoolean().Should().BeFalse();
        saved.GetProperty("version").GetString().Should().Be("1");
        (await RawAsync(client, HttpMethod.Put, "/api/v1/me/notification-preferences", Customer("noa"), new { inquiryRepliesPush = false, reviewRequestsPush = false }, "\"0\""))
            .StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await SendAsync(client, HttpMethod.Get, "/api/v1/me/notification-preferences", Customer("dana"))).GetProperty("version").GetString().Should().Be("0", "each account has its own");

        // 2. A device on the account, once per endpoint; a made-up address is refused.
        var phone = new { endpoint = "https://fcm.googleapis.com/fcm/send/noa-phone", keys = new { p256dh = BrowserKey, auth = BrowserAuth }, deviceLabel = "Chrome, Android" };
        var device = await SendAsync(client, HttpMethod.Post, "/api/v1/me/push-subscriptions", Customer("noa"), phone, HttpStatusCode.Created);
        await SendAsync(client, HttpMethod.Post, "/api/v1/me/push-subscriptions", Customer("noa"), phone);
        await ProblemAsync(client, HttpMethod.Post, "/api/v1/me/push-subscriptions", Customer("noa"), new { endpoint = "https://push.example.com/x", phone.keys, phone.deviceLabel }, HttpStatusCode.BadRequest, "push.endpoint_invalid");
        (await SendAsync(client, HttpMethod.Get, "/api/v1/me/push-subscriptions", Customer("noa"))).GetProperty("items").GetArrayLength().Should().Be(1);
        (await SendAsync(client, HttpMethod.Get, "/api/v1/me/push-subscriptions", Customer("dana"))).GetProperty("items").GetArrayLength().Should().Be(0);

        // 3. The business answers: the reply reaches the account's phone. Noon UTC is 14:00 in Israel, outside quiet hours.
        var id = (await SendAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Customer("noa"), Draft(slug), HttpStatusCode.Created)).GetProperty("id").GetString();
        await SendAsync(client, HttpMethod.Post, $"{business}/inquiries/{id}/messages", Customer("owner"), new { body = "אפשר להגיע מחר בבוקר" }, HttpStatusCode.Created);
        var noon = new FixedClock(new DateTimeOffset(DateTime.SpecifyKind(DateTime.UtcNow.Date.AddHours(10), DateTimeKind.Utc)));
        var push = new ScriptedPush(PushOutcome.Accepted);
        await new NotificationDeliveryJob(db, noon, _ => Task.FromResult<IPushSender?>(push)).RunAsync(CancellationToken.None);
        push.Sent.Select(m => m.Target.Endpoint).Should().Equal("https://fcm.googleapis.com/fcm/send/noa-phone");
        JsonSerializer.Deserialize<JsonElement>(push.Sent[0].Payload).GetProperty("kind").GetString().Should().Be("inquiry.reply");
        (await SendAsync(client, HttpMethod.Get, "/api/v1/me/push-subscriptions", Customer("noa"))).GetProperty("items")[0].GetProperty("lastSuccessAt").ValueKind.Should().Be(JsonValueKind.String);

        // 4. Replies switched off: the next one stays in the app (the chat) and its push line says why.
        await SendAsync(client, HttpMethod.Put, "/api/v1/me/notification-preferences", Customer("noa"), new { inquiryRepliesPush = false, reviewRequestsPush = false }, ifMatch: "\"1\"");
        await SendAsync(client, HttpMethod.Post, $"/api/v1/me/inquiries/{id}/read", Customer("noa"), expected: HttpStatusCode.NoContent);
        await SendAsync(client, HttpMethod.Post, $"{business}/inquiries/{id}/messages", Customer("owner"), new { body = "או ביום ראשון" }, HttpStatusCode.Created);
        var quiet = new ScriptedPush(PushOutcome.Accepted);
        await new NotificationDeliveryJob(db, noon, _ => Task.FromResult<IPushSender?>(quiet)).RunAsync(CancellationToken.None);
        quiet.Sent.Should().BeEmpty();
        (await db.AsMasterAsync(
            "SELECT string_agg(d.skip_reason, ',') FROM notifications.deliveries d JOIN notifications.requests r ON r.organization_id = d.organization_id AND r.id = d.request_id WHERE r.organization_id = $1 AND r.kind = 'inquiry.reply' AND d.channel = 'push' AND d.status = 'skipped'",
            businessId)).Should().Be("preference_off");

        // 5. The device goes.
        await SendAsync(client, HttpMethod.Delete, $"/api/v1/me/push-subscriptions/{device.GetProperty("id").GetString()}", Customer("noa"), expected: HttpStatusCode.NoContent);
        await ProblemAsync(client, HttpMethod.Delete, $"/api/v1/me/push-subscriptions/{device.GetProperty("id").GetString()}", Customer("noa"), null, HttpStatusCode.NotFound, "push_subscription.not_found");
    }

    [Fact]
    public async Task APhoneAccountWithoutAName_IsAskedForOne_BeforeItsFirstInquiry()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (business, businessId, slug) = await PublishedBusinessAsync(db, client, "owner", "מיזוג השרון");
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("yael"));
        // What phone sign-in (M-6) makes when the person skips the name: a verified phone, no email, no name.
        await db.AsMasterAsync(
            "UPDATE identity.user_accounts SET phone_e164 = '+972501234567', phone_verified_at = now(), email = NULL, display_name = NULL WHERE email = 'yael@example.com'");

        await ProblemAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Customer("yael"), Draft(slug), HttpStatusCode.BadRequest, "inquiry.name_required");
        (await db.AsMasterAsync("SELECT count(*) FROM people.people WHERE organization_id = $1 AND source = 'inquiry'", businessId)).Should().Be(0L);

        await SendAsync(client, HttpMethod.Patch, "/api/v1/me", Customer("yael"), new { displayName = "יעל כהן" });
        await SendAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Customer("yael"), Draft(slug), HttpStatusCode.Created);
        (await SendAsync(client, HttpMethod.Get, $"{business}/inquiries", Customer("owner"))).GetProperty("items")[0].GetProperty("customerName").GetString().Should().Be("יעל כהן");
    }

    [Fact]
    public async Task AWonInquiry_BringsAReviewLinkAWeekLater_AndTheReviewAndReplyTimeReachTheDirectory()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (business, businessId, slug) = await PublishedBusinessAsync(db, client, "owner", "מיזוג השרון");
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("noa"));
        await SendAsync(client, HttpMethod.Patch, "/api/v1/me", Customer("noa"), new { displayName = "נועה כהן" });
        var id = (await SendAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Customer("noa"), Draft(slug), HttpStatusCode.Created)).GetProperty("id").GetString()!;
        (await db.AsMasterAsync("SELECT response_minutes_p50 FROM marketplace.directory_entries WHERE organization_id = $1", businessId)).Should().Be(DBNull.Value);
        (await SendAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{slug}", Customer("owner"))).GetProperty("responseMinutes").ValueKind
            .Should().Be(JsonValueKind.Null, "no reply yet means no data, not 0 minutes");
        (await SendAsync(client, HttpMethod.Get, "/api/v1/public/directory", Customer("owner"))).GetProperty("items")[0].GetProperty("responseMinutes").ValueKind
            .Should().Be(JsonValueKind.Null);

        // The first answer, 30 minutes after the inquiry, sets the directory's reply time at once (docs/54 section 4).
        await db.AsMasterAsync("UPDATE marketplace.inquiries SET created_at = now() - interval '30 minutes' WHERE organization_id = $1", businessId);
        await SendAsync(client, HttpMethod.Post, $"{business}/inquiries/{id}/messages", Customer("owner"), new { body = "אפשר להגיע מחר" }, HttpStatusCode.Created);
        (await db.AsMasterAsync("SELECT response_minutes_p50 FROM marketplace.directory_entries WHERE organization_id = $1", businessId)).Should().Be(30);
        (await SendAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{slug}", Customer("owner"))).GetProperty("responseMinutes").GetInt32()
            .Should().Be(30, "the business page shows the same typical reply time");

        // Marked won: nothing is due yet; no link waits.
        await SendAsync(client, HttpMethod.Put, $"{business}/inquiries/{id}/status", Customer("owner"), new { status = "won" });
        (await InquiryReviewRequests.IssueDueAsync(db, TimeProvider.System, CancellationToken.None)).Should().Be(0);
        (await SendAsync(client, HttpMethod.Get, $"/api/v1/me/inquiries/{id}", Customer("noa"))).GetProperty("reviewAvailable").GetBoolean().Should().BeFalse();
        await ProblemAsync(client, HttpMethod.Post, $"/api/v1/me/inquiries/{id}/review-link", Customer("noa"), null, HttpStatusCode.NotFound, "review_request.not_found");

        // Seven days after the job was done, the daily run asks once and tells the customer.
        await db.AsMasterAsync("UPDATE marketplace.inquiries SET done_at = now() - interval '8 days' WHERE organization_id = $1", businessId);
        (await InquiryReviewRequests.IssueDueAsync(db, TimeProvider.System, CancellationToken.None)).Should().Be(1);
        (await InquiryReviewRequests.IssueDueAsync(db, TimeProvider.System, CancellationToken.None)).Should().Be(0, "one request per inquiry");
        (await db.AsMasterAsync("SELECT count(*) FROM notifications.inbox_items WHERE organization_id = $1 AND kind = 'review.request'", businessId)).Should().Be(1L);
        (await SendAsync(client, HttpMethod.Get, $"/api/v1/me/inquiries/{id}", Customer("noa"))).GetProperty("reviewAvailable").GetBoolean().Should().BeTrue();
        (await SendAsync(client, HttpMethod.Get, $"{business}/inquiries/{id}", Customer("owner"))).GetProperty("reviewAvailable").GetBoolean().Should().BeFalse();

        // Only the inquiry's customer opens the link; each call hands out a fresh token and the one before stops working.
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("tal"));
        await ProblemAsync(client, HttpMethod.Post, $"/api/v1/me/inquiries/{id}/review-link", Customer("tal"), null, HttpStatusCode.NotFound, "inquiry.not_found");
        var stale = (await SendAsync(client, HttpMethod.Post, $"/api/v1/me/inquiries/{id}/review-link", Customer("noa"))).GetProperty("token").GetString()!;
        var token = (await SendAsync(client, HttpMethod.Post, $"/api/v1/me/inquiries/{id}/review-link", Customer("noa"))).GetProperty("token").GetString()!;
        (await RawAsync(client, HttpMethod.Post, "/api/v1/public/review-links/preview", null, new { token = stale })).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await RawAsync(client, HttpMethod.Post, "/api/v1/public/review-links/preview", null, new { token })).StatusCode.Should().Be(HttpStatusCode.OK);

        // The review is published and the directory's rating follows at once.
        await SendAsync(client, HttpMethod.Post, "/api/v1/reviews", Customer("noa"), new { token, scoreQuality = 5, scorePrice = 4, scoreTime = 5, scoreAttitude = 4 }, HttpStatusCode.Created);
        (await db.AsMasterAsync("SELECT rating_avg FROM marketplace.directory_entries WHERE organization_id = $1", businessId)).Should().Be(4.5m);
        (await db.AsMasterAsync("SELECT rating_count FROM marketplace.directory_entries WHERE organization_id = $1", businessId)).Should().Be(1);
        (await db.AsMasterAsync("SELECT (SELECT count(*) FROM marketplace.reviews r WHERE r.organization_id = $1 AND r.inquiry_id = i.id) FROM marketplace.inquiries i WHERE i.organization_id = $1", businessId))
            .Should().Be(1L, "the review is tied to the inquiry");
        (await SendAsync(client, HttpMethod.Get, $"/api/v1/me/inquiries/{id}", Customer("noa"))).GetProperty("reviewAvailable").GetBoolean().Should().BeFalse();

        // The daily rebuild keeps both (they come from the reviews and the inquiries themselves).
        await DirectoryIndex.RebuildAsync(db, TimeProvider.System, CancellationToken.None);
        (await db.AsMasterAsync("SELECT rating_count FROM marketplace.directory_entries WHERE organization_id = $1", businessId)).Should().Be(1);
        (await db.AsMasterAsync("SELECT response_minutes_p50 FROM marketplace.directory_entries WHERE organization_id = $1", businessId)).Should().Be(30);
    }

    [Fact]
    public async Task AnInquiry_IsValidated_AndLimited()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (_, _, slug) = await PublishedBusinessAsync(db, client, "owner", "מיזוג השרון");
        var (_, _, hidden) = await BusinessWithPageAsync(client, "owner-b", "אינסטלציה ברק");
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("noa"));

        (await RawAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", token: null, Draft(slug))).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        await ProblemAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Customer("noa"), Draft(hidden), HttpStatusCode.NotFound, "business.not_found");
        await ProblemAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Customer("noa"), Draft("no-such-business"), HttpStatusCode.NotFound, "business.not_found");
        await ProblemAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Customer("noa"), Draft(slug, description: "קצר"), HttpStatusCode.BadRequest, "inquiry.description_too_short");
        await ProblemAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Customer("noa"), Draft(slug, urgency: "yesterday"), HttpStatusCode.BadRequest, "inquiry.urgency_invalid");
        await ProblemAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Customer("noa"), Draft(slug, trade: Plumbing), HttpStatusCode.BadRequest, "inquiry.trade_not_offered");
        await ProblemAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Customer("noa"), Draft(slug, city: Herzliya), HttpStatusCode.BadRequest, "inquiry.city_not_served");
        await ProblemAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Customer("owner"), Draft(slug), HttpStatusCode.BadRequest, "inquiry.own_business");

        // Two a week to one business, then 429; nothing was written by the refused one.
        await SendAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Customer("noa"), Draft(slug), HttpStatusCode.Created);
        var second = await SendAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Customer("noa"), Draft(slug), HttpStatusCode.Created);
        await ProblemAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Customer("noa"), Draft(slug), HttpStatusCode.TooManyRequests, "inquiry.business_limit");
        (await SendAsync(client, HttpMethod.Get, "/api/v1/me/inquiries", Customer("noa"))).GetProperty("items").GetArrayLength().Should().Be(2);

        // Five a day across businesses, counted before the weekly limit: three more today make the next one the sixth.
        await db.AsMasterAsync(
            """
            INSERT INTO marketplace.inquiries (organization_id, id, customer_account_id, customer_person_id, trade_id, city_id, description, urgency, last_message_at, customer_read_at, created_at, updated_at)
            SELECT organization_id, gen_random_uuid(), customer_account_id, customer_person_id, trade_id, city_id, description, urgency, now(), now(), now() - interval '1 hour', now()
            FROM (SELECT * FROM marketplace.inquiries LIMIT 1) i, generate_series(1, 3)
            """);
        await ProblemAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Customer("noa"), Draft(slug), HttpStatusCode.TooManyRequests, "inquiry.daily_limit");

        // Messages: empty and too long are refused.
        var id = second.GetProperty("id").GetString();
        await ProblemAsync(client, HttpMethod.Post, $"/api/v1/me/inquiries/{id}/messages", Customer("noa"), new { body = "   " }, HttpStatusCode.BadRequest, "message.body_required");
        await ProblemAsync(client, HttpMethod.Post, $"/api/v1/me/inquiries/{id}/messages", Customer("noa"), new { body = new string('א', 2001) }, HttpStatusCode.BadRequest, "message.body_too_long");
    }

    [Fact]
    public async Task Inquiries_NeverCrossBusinessesOrCustomers()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (businessA, businessAId, slugA) = await PublishedBusinessAsync(db, client, "owner-a", "מיזוג אלון");
        var (businessB, businessBId, slugB) = await PublishedBusinessAsync(db, client, "owner-b", "מיזוג ברק");
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("noa"));
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("tal"));
        var toA = (await SendAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Customer("noa"), Draft(slugA), HttpStatusCode.Created)).GetProperty("id").GetString()!;
        var toB = (await SendAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Customer("tal"), Draft(slugB, description: "צריך התקנה של מזגן חדש בחדר"), HttpStatusCode.Created)).GetProperty("id").GetString()!;

        // Between businesses: B's owner sees only B's inquiry, and A's is not found from B's tenant or A's path.
        var inboxB = await SendAsync(client, HttpMethod.Get, $"{businessB}/inquiries", Customer("owner-b"));
        inboxB.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("id").GetString()).Should().Equal(toB);
        await ProblemAsync(client, HttpMethod.Get, $"{businessB}/inquiries/{toA}", Customer("owner-b"), null, HttpStatusCode.NotFound, "inquiry.not_found");
        await ProblemAsync(client, HttpMethod.Post, $"{businessB}/inquiries/{toA}/messages", Customer("owner-b"), new { body = "שלום" }, HttpStatusCode.NotFound, "inquiry.not_found");
        await ProblemAsync(client, HttpMethod.Put, $"{businessB}/inquiries/{toA}/status", Customer("owner-b"), new { status = "lost" }, HttpStatusCode.NotFound, "inquiry.not_found");
        await ProblemAsync(client, HttpMethod.Post, $"{businessB}/inquiries/{toA}/read", Customer("owner-b"), null, HttpStatusCode.NotFound, "inquiry.not_found");
        (await RawAsync(client, HttpMethod.Get, $"{businessA}/inquiries/{toA}", Customer("owner-b"))).StatusCode.Should().Be(HttpStatusCode.NotFound);

        // Between customers: Tal never sees Noa's, by list or by id.
        (await SendAsync(client, HttpMethod.Get, "/api/v1/me/inquiries", Customer("tal"))).GetProperty("items").EnumerateArray()
            .Select(i => i.GetProperty("id").GetString()).Should().Equal(toB);
        await ProblemAsync(client, HttpMethod.Get, $"/api/v1/me/inquiries/{toA}", Customer("tal"), null, HttpStatusCode.NotFound, "inquiry.not_found");
        await ProblemAsync(client, HttpMethod.Post, $"/api/v1/me/inquiries/{toA}/messages", Customer("tal"), new { body = "שלום" }, HttpStatusCode.NotFound, "inquiry.not_found");
        await ProblemAsync(client, HttpMethod.Post, $"/api/v1/me/inquiries/{toA}/close", Customer("tal"), null, HttpStatusCode.NotFound, "inquiry.not_found");
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.inquiry_messages WHERE organization_id = $1", businessAId)).Should().Be(1L);

        // In the database: B's tenant reads no row of A; a customer context reads only that customer's rows.
        await using (var unitOfWork = await UnitOfWork.BeginAsync(db, DatabaseRole.Application, Guid.CreateVersion7(), businessBId, CancellationToken.None))
        {
            await using var read = unitOfWork.Command("SELECT string_agg(DISTINCT organization_id::text, ',') FROM marketplace.inquiry_messages");
            (await read.ExecuteScalarAsync()).Should().Be(businessBId.ToString());
            await using var write = unitOfWork.Command(
                "INSERT INTO marketplace.inquiry_messages (organization_id, inquiry_id, id, author, body, created_at) VALUES ($1, $2, $3, 'business', 'x', now())",
                businessAId, Guid.Parse(toA), Guid.CreateVersion7());
            var across = () => write.ExecuteNonQueryAsync();
            (await across.Should().ThrowAsync<PostgresException>()).Which.SqlState.Should().Be("42501");
        }

        var tal = (Guid)(await db.AsMasterAsync("SELECT customer_account_id FROM marketplace.inquiries WHERE organization_id = $1", businessBId))!;
        await using (var unitOfWork = await UnitOfWork.BeginAsync(db, DatabaseRole.Application, tal, null, CancellationToken.None))
        {
            await using var read = unitOfWork.Command("SELECT string_agg(i.id::text, ',') FROM marketplace.inquiries i");
            (await read.ExecuteScalarAsync()).Should().Be(toB);
            await using var messages = unitOfWork.Command("SELECT count(*) FROM marketplace.inquiry_messages");
            (await messages.ExecuteScalarAsync()).Should().Be(1L);
        }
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

    private WebApplicationFactory<Program> Factory(MigratedDatabase db, IReadOnlyDictionary<string, string>? settings = null)
    {
        var key = new RsaSecurityKey(rsa) { KeyId = "test-key" };
        return new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            foreach (var (name, value) in settings ?? new Dictionary<string, string>())
            {
                builder.UseSetting(name, value);
            }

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

    private const string BrowserKey = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
    private const string BrowserAuth = "BTBZMqHH6r4Tts7J_aSIgg";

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
