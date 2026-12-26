using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FluentAssertions;
using ProMarket.IntegrationTests.DatabaseMigrator;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Notifications.Application;
using ProMarket.Platform.Modules.Notifications.Domain;
using ProMarket.Platform.Modules.Notifications.Infrastructure;
using Xunit;

namespace ProMarket.IntegrationTests.Api;

/// <summary>
/// The WhatsApp channel (task M-7, docs/56 section 2.1) through the real API host and a migrated PostgreSQL 18: the
/// opt-in on the contact form and in settings with its proof, the delivery job choosing WhatsApp over push, Meta's
/// signed webhook (statuses, the fallback to push, STOP), quiet hours, the caps and at-most-once sending. Fictional
/// people and numbers only; nothing leaves the test (local and scripted senders).
/// </summary>
public sealed partial class InquiryFlowTests
{
    private const string AppSecret = "whatsapp-app-secret-for-tests";
    private const string VerifyToken = "whatsapp-verify-token-for-tests";

    private static readonly Dictionary<string, string> WhatsAppOn = new()
    {
        ["WHATSAPP_NOTIFICATIONS"] = "local",
        ["WHATSAPP_APP_SECRET"] = AppSecret,
        ["WHATSAPP_WEBHOOK_VERIFY_TOKEN"] = VerifyToken
    };

    [Fact]
    public async Task ACustomerWhoOptedIn_HearsTheReplyOnWhatsApp_AndPushStepsInWhenWhatsAppFails()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db, WhatsAppOn);
        var client = factory.CreateClient();
        var (business, businessId, slug) = await PublishedBusinessAsync(db, client, "owner", "מיזוג השרון");
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("noa"));
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("dan"));

        // 1. Without a verified phone there is nothing to opt in with.
        var none = await SendAsync(client, HttpMethod.Get, "/api/v1/me/whatsapp-consent", Customer("noa"));
        none.GetProperty("available").GetBoolean().Should().BeTrue();
        none.GetProperty("phoneVerified").GetBoolean().Should().BeFalse();
        none.GetProperty("phone").ValueKind.Should().Be(JsonValueKind.Null);
        await ProblemAsync(client, HttpMethod.Put, "/api/v1/me/whatsapp-consent", Customer("noa"), new { granted = true, source = "customer_settings" }, HttpStatusCode.BadRequest, "whatsapp.phone_required");
        await ProblemAsync(client, HttpMethod.Put, "/api/v1/me/whatsapp-consent", Customer("noa"), new { granted = true, source = "operator" }, HttpStatusCode.BadRequest, "whatsapp.source_invalid");

        // 2. With one, the contact form's box opts in, with its proof; another account is not touched.
        await db.AsMasterAsync("UPDATE identity.user_accounts SET phone_e164 = '+972502345678', phone_verified_at = now() WHERE email = 'noa@example.com'");
        var noaId = (Guid)(await db.AsMasterAsync("SELECT id FROM identity.user_accounts WHERE email = 'noa@example.com'"))!;
        var draft = JsonSerializer.SerializeToElement(Draft(slug));
        var withBox = JsonSerializer.Deserialize<Dictionary<string, object?>>(draft.GetRawText())!;
        withBox["whatsAppOptIn"] = true;
        var id = (await SendAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Customer("noa"), withBox, HttpStatusCode.Created)).GetProperty("id").GetString()!;
        var consent = await SendAsync(client, HttpMethod.Get, "/api/v1/me/whatsapp-consent", Customer("noa"));
        consent.GetProperty("granted").GetBoolean().Should().BeTrue();
        consent.GetProperty("phone").GetString().Should().Be("050-***-5678");
        consent.GetProperty("textVersion").GetString().Should().Be(WhatsAppConsentText.Version);
        (await db.AsMasterAsync("SELECT string_agg(state || ':' || source, ',') FROM notifications.whatsapp_consent_events WHERE user_account_id = $1", noaId))
            .Should().Be("granted:contact_form");
        (await SendAsync(client, HttpMethod.Get, "/api/v1/me/whatsapp-consent", Customer("dan"))).GetProperty("granted").GetBoolean().Should().BeFalse();
        (await db.AsMasterAsync("SELECT count(*) FROM notifications.whatsapp_consents WHERE user_account_id = $1", noaId)).Should().Be(1L);
        // Row-level security: one account never reads another's consent.
        await using (var stranger = await UnitOfWork.BeginAsync(db, DatabaseRole.Application, Guid.CreateVersion7(), null, CancellationToken.None))
        await using (var count = stranger.Command("SELECT count(*) FROM notifications.whatsapp_consents"))
        {
            (await count.ExecuteScalarAsync()).Should().Be(0L);
        }


        // 3. A device too, so push could go; the business answers at 14:00 Israel time.
        var device = new { endpoint = "https://fcm.googleapis.com/fcm/send/noa-phone", keys = new { p256dh = BrowserKey, auth = BrowserAuth }, deviceLabel = "Chrome, Android" };
        await SendAsync(client, HttpMethod.Post, "/api/v1/me/push-subscriptions", Customer("noa"), device, HttpStatusCode.Created);
        await SendAsync(client, HttpMethod.Post, $"{business}/inquiries/{id}/messages", Customer("owner"), new { body = "אפשר להגיע מחר בבוקר" }, HttpStatusCode.Created);
        var noon = new FixedClock(new DateTimeOffset(DateTime.SpecifyKind(DateTime.UtcNow.Date.AddHours(10), DateTimeKind.Utc)));
        var whatsApp = new LocalWhatsAppSender(_ => { });
        var push = new ScriptedPush(PushOutcome.Accepted);
        var job = new NotificationDeliveryJob(db, noon, _ => Task.FromResult<IPushSender?>(push), _ => Task.FromResult<IWhatsAppSender?>(whatsApp));
        await job.RunAsync(CancellationToken.None);

        var sent = whatsApp.Sent.Should().ContainSingle().Subject;
        sent.PhoneE164.Should().Be("+972502345678");
        sent.Template.Should().Be("promarket_inquiry_reply");
        sent.Language.Should().Be("he");
        sent.BodyParameters.Should().Equal("מיזוג השרון");
        sent.ButtonUrlSuffix.Should().Be(id);
        push.Sent.Should().BeEmpty("WhatsApp took the reply; the owner has neither a phone nor a device");
        job.LastWhatsApp!.Accepted.Should().Be(1);
        (await LinesAsync(db, businessId, "inquiry.reply")).Should().Be("push:skipped:other_channel,whatsapp:accepted:");
        (await LinesAsync(db, businessId, "inquiry.new")).Should().Contain("whatsapp:skipped:undeliverable", "the owner has no verified phone");
        var wamid = (string)(await db.AsMasterAsync("SELECT wamid FROM notifications.whatsapp_messages WHERE organization_id = $1", businessId))!;

        // 4. Idempotent: a second run sends nothing again.
        await job.RunAsync(CancellationToken.None);
        whatsApp.Sent.Should().HaveCount(1);

        // 5. The webhook: registration with the verify token; unsigned and wrongly signed calls change nothing.
        (await client.GetStringAsync($"/api/v1/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token={VerifyToken}&hub.challenge=1158201444")).Should().Be("1158201444");
        (await client.GetAsync("/api/v1/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong-token-value&hub.challenge=1")).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        var delivered = StatusEvent(wamid, "delivered");
        (await PostWebhookAsync(client, delivered, null)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        (await PostWebhookAsync(client, delivered, "another-secret-entirely")).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        (await LinesAsync(db, businessId, "inquiry.reply")).Should().Be("push:skipped:other_channel,whatsapp:accepted:");

        // 6. Delivered, then a late "sent" (no step back), then failed after delivery (ignored).
        (await PostWebhookAsync(client, delivered, AppSecret)).StatusCode.Should().Be(HttpStatusCode.OK);
        (await PostWebhookAsync(client, StatusEvent(wamid, "sent"), AppSecret)).StatusCode.Should().Be(HttpStatusCode.OK);
        (await db.AsMasterAsync("SELECT status FROM notifications.whatsapp_messages WHERE wamid = $1", wamid)).Should().Be("delivered");
        (await LinesAsync(db, businessId, "inquiry.reply")).Should().Be("push:skipped:other_channel,whatsapp:delivered:");

        // 7. The next reply fails at Meta: its line is failed and push goes instead on the next run (the fallback).
        await SendAsync(client, HttpMethod.Post, $"/api/v1/me/inquiries/{id}/read", Customer("noa"), expected: HttpStatusCode.NoContent);
        await SendAsync(client, HttpMethod.Post, $"{business}/inquiries/{id}/messages", Customer("owner"), new { body = "או ביום ראשון" }, HttpStatusCode.Created);
        await job.RunAsync(CancellationToken.None);
        var second = (string)(await db.AsMasterAsync("SELECT wamid FROM notifications.whatsapp_messages WHERE organization_id = $1 AND wamid <> $2", businessId, wamid))!;
        (await PostWebhookAsync(client, StatusEvent(second, "failed", 131026), AppSecret)).StatusCode.Should().Be(HttpStatusCode.OK);
        (await db.AsMasterAsync("SELECT error_code FROM notifications.whatsapp_messages WHERE wamid = $1", second)).Should().Be("wa_131026");
        await job.RunAsync(CancellationToken.None);
        push.Sent.Select(p => p.Target.Endpoint).Should().Equal("https://fcm.googleapis.com/fcm/send/noa-phone");
        JsonSerializer.Deserialize<JsonElement>(push.Sent[0].Payload).GetProperty("kind").GetString().Should().Be("inquiry.reply");

        // 8. "הסר" on WhatsApp withdraws the consent; an answer from an unknown number changes nothing.
        (await PostWebhookAsync(client, ReplyEvent("972502345678", "הסר"), AppSecret)).StatusCode.Should().Be(HttpStatusCode.OK);
        (await PostWebhookAsync(client, ReplyEvent("972529999999", "STOP"), AppSecret)).StatusCode.Should().Be(HttpStatusCode.OK);
        (await SendAsync(client, HttpMethod.Get, "/api/v1/me/whatsapp-consent", Customer("noa"))).GetProperty("granted").GetBoolean().Should().BeFalse();
        (await db.AsMasterAsync("SELECT string_agg(state || ':' || source, ',' ORDER BY occurred_at) FROM notifications.whatsapp_consent_events WHERE user_account_id = $1", noaId))
            .Should().Be("granted:contact_form,withdrawn:whatsapp_reply");

        // 9. Back on in settings; a changed phone voids it until the person opts in again.
        (await SendAsync(client, HttpMethod.Put, "/api/v1/me/whatsapp-consent", Customer("noa"), new { granted = true, source = "customer_settings" }))
            .GetProperty("granted").GetBoolean().Should().BeTrue();
        await db.AsMasterAsync("UPDATE identity.user_accounts SET phone_e164 = '+972527654321' WHERE id = $1", noaId);
        (await SendAsync(client, HttpMethod.Get, "/api/v1/me/whatsapp-consent", Customer("noa"))).GetProperty("granted").GetBoolean().Should().BeFalse();
        (await SendAsync(client, HttpMethod.Put, "/api/v1/me/whatsapp-consent", Customer("noa"), new { granted = false, source = "customer_settings" }))
            .GetProperty("granted").GetBoolean().Should().BeFalse();
    }

    [Fact]
    public async Task ABusinessOptedIn_InQuietHours_WaitsForMorning_AndTheCapsAndRetriesHold()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db, WhatsAppOn);
        var client = factory.CreateClient();
        var (_, businessId, slug) = await PublishedBusinessAsync(db, client, "owner", "מיזוג השרון");
        await db.AsMasterAsync("UPDATE identity.user_accounts SET phone_e164 = '+972541112233', phone_verified_at = now() WHERE email = 'owner@example.com'");
        var opted = await SendAsync(client, HttpMethod.Put, "/api/v1/me/whatsapp-consent", Customer("owner"), new { granted = true, source = "console_settings" });
        opted.GetProperty("granted").GetBoolean().Should().BeTrue();
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("noa"));
        var first = (await SendAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Customer("noa"), Draft(slug), HttpStatusCode.Created)).GetProperty("id").GetString();

        // 1. 23:30 in Israel: WhatsApp waits for 08:00, and push waits for WhatsApp.
        var today = DateTime.SpecifyKind(DateTime.UtcNow.Date, DateTimeKind.Utc);
        var night = new FixedClock(new DateTimeOffset(today.AddHours(21).AddMinutes(30)));
        var whatsApp = new LocalWhatsAppSender(_ => { });
        var push = new ScriptedPush(PushOutcome.Accepted);
        var limits = new WhatsAppLimits(PerRecipientPerHour: 1, PerRecipientPerDay: 20, PlatformPerDay: 300);
        await new NotificationDeliveryJob(db, night, _ => Task.FromResult<IPushSender?>(push), _ => Task.FromResult<IWhatsAppSender?>(whatsApp), limits).RunAsync(CancellationToken.None);
        whatsApp.Sent.Should().BeEmpty();
        (await LinesAsync(db, businessId, "inquiry.new")).Should().Be("whatsapp:queued:");

        // 2. 08:30 the next morning: it goes, with the trade, the city and the console link.
        var morning = new FixedClock(new DateTimeOffset(today.AddDays(1).AddHours(6).AddMinutes(30)));
        await new NotificationDeliveryJob(db, morning, _ => Task.FromResult<IPushSender?>(push), _ => Task.FromResult<IWhatsAppSender?>(whatsApp), limits).RunAsync(CancellationToken.None);
        var sent = whatsApp.Sent.Should().ContainSingle().Subject;
        sent.Template.Should().Be("promarket_inquiry_new");
        sent.BodyParameters.Should().Equal("מיזוג השרון", "מיזוג אוויר", "רעננה");
        sent.ButtonUrlSuffix.Should().Be($"{await OrganizationSlugAsync(db, businessId)}/inquiries/{first}");
        (await LinesAsync(db, businessId, "inquiry.new")).Should().Be("push:skipped:other_channel,whatsapp:accepted:");

        // 3. Past the cap (1 an hour here): skipped as rate_limited, and push is routed as usual.
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("dan"));
        await SendAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Customer("dan"), Draft(slug), HttpStatusCode.Created);
        var run = new NotificationDeliveryJob(db, morning, _ => Task.FromResult<IPushSender?>(push), _ => Task.FromResult<IWhatsAppSender?>(whatsApp), limits);
        await run.RunAsync(CancellationToken.None);
        run.LastWhatsApp!.RateLimited.Should().Be(1);
        whatsApp.Sent.Should().HaveCount(1);
        (await db.AsMasterAsync(
            "SELECT count(*) FROM notifications.deliveries d JOIN notifications.requests r ON r.organization_id = d.organization_id AND r.id = d.request_id WHERE d.organization_id = $1 AND r.kind = 'inquiry.new' AND d.channel = 'whatsapp' AND d.skip_reason = 'rate_limited'",
            businessId)).Should().Be(1L);
        (await db.AsMasterAsync(
            "SELECT count(*) FROM notifications.deliveries d JOIN notifications.requests r ON r.organization_id = d.organization_id AND r.id = d.request_id WHERE d.organization_id = $1 AND r.kind = 'inquiry.new' AND d.channel = 'push' AND d.skip_reason = 'no_subscription'",
            businessId)).Should().Be(1L, "push went its usual way (the owner has no device)");

        // 4. Meta busy: retried later, never twice at once; a line a dead worker left in `sending` is never resent.
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("lior"));
        await SendAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Customer("lior"), Draft(slug), HttpStatusCode.Created);
        var busy = new ScriptedWhatsApp(WhatsAppSendOutcome.Retry);
        var later = new FixedClock(new DateTimeOffset(today.AddDays(1).AddHours(9)));
        var open = new WhatsAppLimits(5, 20, 300);
        await new NotificationDeliveryJob(db, later, _ => Task.FromResult<IPushSender?>(push), _ => Task.FromResult<IWhatsAppSender?>(busy), open).RunAsync(CancellationToken.None);
        busy.Calls.Should().Be(1);
        (await db.AsMasterAsync("SELECT status FROM notifications.deliveries WHERE organization_id = $1 AND channel = 'whatsapp' AND attempts = 1 AND last_error_code = 'http_503'", businessId))
            .Should().Be("retry_scheduled");
        await db.AsMasterAsync("UPDATE notifications.deliveries SET status = 'sending', updated_at = $2 WHERE organization_id = $1 AND channel = 'whatsapp' AND status = 'retry_scheduled'", businessId, later.GetUtcNow().AddMinutes(-15));
        await new NotificationDeliveryJob(db, later, _ => Task.FromResult<IPushSender?>(push), _ => Task.FromResult<IWhatsAppSender?>(busy), open).RunAsync(CancellationToken.None);
        busy.Calls.Should().Be(1, "an unknown outcome is never sent again");

        // 5. The kill switch: nothing goes by WhatsApp, no line is made.
        var lines = await db.AsMasterAsync("SELECT count(*) FROM notifications.deliveries WHERE organization_id = $1 AND channel = 'whatsapp'", businessId);
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("maya"));
        await SendAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Customer("maya"), Draft(slug), HttpStatusCode.Created);
        await new NotificationDeliveryJob(db, later, _ => Task.FromResult<IPushSender?>(push), _ => Task.FromResult<IWhatsAppSender?>(busy), open with { SendsDisabled = true }).RunAsync(CancellationToken.None);
        busy.Calls.Should().Be(1);
        (await db.AsMasterAsync("SELECT count(*) FROM notifications.deliveries WHERE organization_id = $1 AND channel = 'whatsapp'", businessId)).Should().Be(lines);
        (await db.AsMasterAsync("SELECT count(*) FROM notifications.deliveries WHERE organization_id = $1 AND channel = 'whatsapp' AND status = 'dead' AND last_error_code = 'unknown_outcome'", businessId))
            .Should().Be(1L);
        (await db.AsMasterAsync("SELECT count(*) FROM audit.audit_events WHERE organization_id = $1 AND action = 'notification.sent' AND data ->> 'channel' = 'whatsapp' AND data::text NOT LIKE '%9725%'", businessId))
            .Should().Be(1L, "audited without the number");
    }

    [Fact]
    public async Task WithWhatsAppOff_TheOptInIsNotOffered_AndTheWebhookDoesNotExist()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("noa"));
        (await SendAsync(client, HttpMethod.Get, "/api/v1/me/whatsapp-consent", Customer("noa"))).GetProperty("available").GetBoolean().Should().BeFalse();
        (await PostWebhookAsync(client, StatusEvent("wamid.x", "delivered"), AppSecret)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await client.GetAsync($"/api/v1/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token={VerifyToken}&hub.challenge=1")).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await RawAsync(client, HttpMethod.Get, "/api/v1/me/whatsapp-consent", null)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    /// <summary>Every delivery line of a kind in the business, `channel:status:reason`, sorted.</summary>
    private static async Task<string?> LinesAsync(MigratedDatabase db, Guid businessId, string kind) =>
        (string?)await db.AsMasterAsync(
            """
            SELECT string_agg(d.channel || ':' || d.status || ':' || coalesce(d.skip_reason, ''), ',' ORDER BY d.channel, d.status)
            FROM notifications.deliveries d JOIN notifications.requests r ON r.organization_id = d.organization_id AND r.id = d.request_id
            WHERE d.organization_id = $1 AND r.kind = $2 AND d.channel IN ('push', 'whatsapp')
            """,
            businessId, kind);

    private static async Task<string> OrganizationSlugAsync(MigratedDatabase db, Guid businessId) =>
        (string)(await db.AsMasterAsync("SELECT slug FROM organizations.organizations WHERE id = $1", businessId))!;

    private static string StatusEvent(string wamid, string status, int? error = null) =>
        JsonSerializer.Serialize(new
        {
            @object = "whatsapp_business_account",
            entry = new[]
            {
                new
                {
                    id = "1",
                    changes = new[]
                    {
                        new
                        {
                            field = "messages",
                            value = new
                            {
                                statuses = new[]
                                {
                                    new { id = wamid, status, timestamp = "1766650000", errors = error is { } code ? new[] { new { code } } : null }
                                }
                            }
                        }
                    }
                }
            }
        });

    private static string ReplyEvent(string from, string text) =>
        JsonSerializer.Serialize(new
        {
            @object = "whatsapp_business_account",
            entry = new[] { new { id = "1", changes = new[] { new { field = "messages", value = new { messages = new[] { new { from, type = "text", text = new { body = text } } } } } } } }
        });

    private static async Task<HttpResponseMessage> PostWebhookAsync(HttpClient client, string json, string? secret)
    {
        var body = Encoding.UTF8.GetBytes(json);
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/v1/webhooks/whatsapp") { Content = new ByteArrayContent(body) };
        request.Content.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue("application/json");
        if (secret is not null)
        {
            request.Headers.Add("X-Hub-Signature-256", "sha256=" + Convert.ToHexStringLower(HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), body)));
        }

        return await client.SendAsync(request);
    }
}

/// <summary>Answers every template with one outcome and counts the calls.</summary>
internal sealed class ScriptedWhatsApp(WhatsAppSendOutcome outcome) : IWhatsAppSender
{
    public int Calls { get; private set; }

    public string Name => "scripted";

    public bool IsAvailable => true;

    public Task<WhatsAppSendResult> SendAsync(WhatsAppTemplateMessage message, CancellationToken cancellationToken)
    {
        Calls++;
        return Task.FromResult(outcome == WhatsAppSendOutcome.Accepted
            ? new WhatsAppSendResult(outcome, $"wamid.scripted.{Calls}", null)
            : new WhatsAppSendResult(outcome, null, "http_503"));
    }
}
