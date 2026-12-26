using System.Net;
using System.Text.Json;
using FluentAssertions;
using Microsoft.Extensions.DependencyInjection;
using ProMarket.IntegrationTests.DatabaseMigrator;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Marketplace.Application;
using ProMarket.Platform.Modules.Privacy.Application;
using Xunit;

namespace ProMarket.IntegrationTests.Api;

/// <summary>
/// Task TRUST-1 (docs/55 sections 9 and 10): complaints about a job and the "מורשה" licence badge, through the real API
/// host and a migrated PostgreSQL 18. Fictional businesses and people only.
/// </summary>
public sealed partial class ReviewFlowTests
{
    [Fact]
    public async Task AComplaint_OpensNotifiesAnswersOnce_IsClosedByTheOperator_AndStaysWithinItsTenantAndCustomer()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (business, businessId, slug) = await PublishedBusinessAsync(db, client, "owner", "מיזוג השרון");
        var (other, _, _) = await PublishedBusinessAsync(db, client, "owner-b", "מיזוג אחר");
        await RegisterOperatorAsync(db, "kris");
        await JoinByInvitationAsync(client, business, "owner", "noa", "admin");

        // 1. A customer contacts the business, then reports a problem; no complaint without an inquiry of one's own.
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("dana"));
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("yossi"));
        var inquiry = await SendAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Customer("dana"), new
        {
            businessSlug = slug,
            tradeId = AirConditioning,
            cityId = Raanana,
            description = "המזגן בסלון מטפטף מים כבר יומיים",
            urgency = "this_week",
        }, HttpStatusCode.Created);
        var inquiryId = inquiry.GetProperty("id").GetGuid();
        var report = new { category = "no_show", description = "הטכנאי קבע ולא הגיע, ולא ענה לטלפון", mediaIds = Array.Empty<Guid>() };
        await ProblemAsync(client, HttpMethod.Post, $"/api/v1/me/inquiries/{inquiryId}/complaints", Customer("yossi"), report, HttpStatusCode.NotFound, "inquiry.not_found");
        await ProblemAsync(client, HttpMethod.Post, $"/api/v1/me/inquiries/{inquiryId}/complaints", Customer("dana"), report with { category = "bogus" }, HttpStatusCode.BadRequest, "complaint.category_invalid");
        await ProblemAsync(client, HttpMethod.Post, $"/api/v1/me/inquiries/{inquiryId}/complaints", Customer("dana"), report with { description = "קצר" }, HttpStatusCode.BadRequest, "complaint.description_too_short");
        var created = await SendAsync(client, HttpMethod.Post, $"/api/v1/me/inquiries/{inquiryId}/complaints", Customer("dana"), report, HttpStatusCode.Created);
        var complaintId = created.GetProperty("id").GetGuid();
        created.GetProperty("status").GetString().Should().Be("open");
        var business3 = DateTimeOffset.Parse(created.GetProperty("businessDueAt").GetString()!, System.Globalization.CultureInfo.InvariantCulture);
        var decision7 = DateTimeOffset.Parse(created.GetProperty("decisionDueAt").GetString()!, System.Globalization.CultureInfo.InvariantCulture);
        decision7.Should().BeAfter(business3, "the platform's 7 working days outlast the business's 3");
        await ProblemAsync(client, HttpMethod.Post, $"/api/v1/me/inquiries/{inquiryId}/complaints", Customer("dana"), report, HttpStatusCode.Conflict, "complaint.already_open");

        // 2. The owner and the audit: a notice to the owners, no free text in the audit.
        (await db.AsMasterAsync("SELECT count(*) FROM notifications.requests WHERE organization_id = $1 AND kind = 'complaint.new'", businessId)).Should().Be(2L, "the owner and the admin are told");
        var audit = (string)(await db.AsMasterAsync("SELECT string_agg(action || ' ' || coalesce(data::text, ''), ' | ') FROM audit.audit_events WHERE organization_id = $1 AND action LIKE 'complaint%'", businessId))!;
        audit.Should().Contain("complaint.created").And.NotContain("הטכנאי").And.NotContain("טלפון");

        // 3. Tenant isolation: another business sees nothing and cannot read or answer it; another customer cannot read it.
        (await SendAsync(client, HttpMethod.Get, $"{other}/complaints", Customer("owner-b"))).GetProperty("items").GetArrayLength().Should().Be(0);
        (await RawAsync(client, HttpMethod.Get, $"{other}/complaints/{complaintId}", Customer("owner-b"))).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await RawAsync(client, HttpMethod.Post, $"{other}/complaints/{complaintId}/answer", Customer("owner-b"), new { answer = "לא שלי" })).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await RawAsync(client, HttpMethod.Get, $"/api/v1/me/complaints/{complaintId}", Customer("yossi"))).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await SendAsync(client, HttpMethod.Get, "/api/v1/me/complaints", Customer("yossi"))).GetProperty("items").GetArrayLength().Should().Be(0);
        (await RawAsync(client, HttpMethod.Get, "/api/v1/platform/marketplace/complaints", Customer("owner"))).StatusCode.Should().Be(HttpStatusCode.Unauthorized);

        // 4. The owner reads and answers once; an admin may read but not answer.
        var mine = await SendAsync(client, HttpMethod.Get, $"{business}/complaints", Customer("owner"));
        mine.GetProperty("openCount").GetInt32().Should().Be(1);
        mine.GetProperty("items")[0].GetProperty("description").GetString().Should().Contain("הטכנאי קבע");
        (await RawAsync(client, HttpMethod.Post, $"{business}/complaints/{complaintId}/answer", Customer("noa"), new { answer = "ניסיון של מנהל" })).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        var answered = await SendAsync(client, HttpMethod.Post, $"{business}/complaints/{complaintId}/answer", Customer("owner"), new { answer = "מתנצלים, הטכנאי חלה. נתאם מחדש." });
        answered.GetProperty("businessAnswer").GetString().Should().Contain("הטכנאי חלה");
        await ProblemAsync(client, HttpMethod.Post, $"{business}/complaints/{complaintId}/answer", Customer("owner"), new { answer = "עוד תגובה" }, HttpStatusCode.Conflict, "complaint.already_answered");
        (await db.AsMasterAsync("SELECT count(*) FROM notifications.requests WHERE kind = 'complaint.answered'")).Should().Be(1L, "the customer is told");

        // 5. The operator's queue shows the per-business counts; closing needs an outcome and a note; suspension unlists.
        var queue = await SendAsync(client, HttpMethod.Get, "/api/v1/platform/marketplace/complaints", Operator("kris"));
        var queued = queue.GetProperty("items").EnumerateArray().Single();
        queued.GetProperty("businessOpenCount").GetInt32().Should().Be(1);
        queued.GetProperty("businessTotalCount").GetInt32().Should().Be(1);
        await ProblemAsync(client, HttpMethod.Post, $"/api/v1/platform/marketplace/complaints/{complaintId}/decision", Operator("kris"), new { outcome = "bogus", note = "הערה קצרה" }, HttpStatusCode.BadRequest, "complaint.outcome_invalid");
        await ProblemAsync(client, HttpMethod.Post, $"/api/v1/platform/marketplace/complaints/{complaintId}/decision", Operator("kris"), new { outcome = "warning", note = "x" }, HttpStatusCode.BadRequest, "complaint.note_length");
        var closed = await SendAsync(client, HttpMethod.Post, $"/api/v1/platform/marketplace/complaints/{complaintId}/decision", Operator("kris"), new { outcome = "warning", note = "העסק קיבל אזהרה ויתאם מחדש" });
        closed.GetProperty("status").GetString().Should().Be("closed");
        await ProblemAsync(client, HttpMethod.Post, $"/api/v1/platform/marketplace/complaints/{complaintId}/decision", Operator("kris"), new { outcome = "resolved", note = "סגירה כפולה" }, HttpStatusCode.Conflict, "complaint.closed");
        var theirs = await SendAsync(client, HttpMethod.Get, $"/api/v1/me/complaints?inquiryId={inquiryId}", Customer("dana"));
        theirs.GetProperty("items")[0].GetProperty("outcomeNote").GetString().Should().Contain("אזהרה");
        (await db.AsMasterAsync("SELECT listed FROM marketplace.businesses WHERE organization_id = $1", businessId)).Should().Be(true, "a warning changes nothing automatically");

        // 6. A second report, closed with suspension, takes the business out of the directory at once.
        var second = await SendAsync(client, HttpMethod.Post, $"/api/v1/me/inquiries/{inquiryId}/complaints", Customer("dana"), report with { category = "behaviour", description = "התנהגות לא הולמת ביחס ללקוחות" }, HttpStatusCode.Created);
        await SendAsync(client, HttpMethod.Post, $"/api/v1/platform/marketplace/complaints/{second.GetProperty("id").GetGuid()}/decision", Operator("kris"), new { outcome = "suspension", note = "השעיה עד בירור מלא" });
        (await db.AsMasterAsync("SELECT listed FROM marketplace.businesses WHERE organization_id = $1", businessId)).Should().Be(false);
        (await RawAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{slug}", token: null)).StatusCode.Should().Be(HttpStatusCode.NotFound);

        // 7. The customer's own export carries the complaint; the business's export carries it too.
        var export = await SendAsync(client, HttpMethod.Get, "/api/v1/me/export", RecentCustomer("dana"));
        export.GetProperty("complaints").GetArrayLength().Should().Be(2);
        var businessExport = await SendAsync(client, HttpMethod.Get, $"{business}/business/export", RecentCustomer("owner"));
        businessExport.GetProperty("complaints").GetArrayLength().Should().Be(2);

        // 8. Retention: 24 months after closing the words, the answer and the photo links go; the category, outcome
        // and the operator's note stay.
        await db.AsMasterAsync("UPDATE marketplace.complaints SET closed_at = now() - interval '25 months' WHERE organization_id = $1 AND id = $2", businessId, complaintId);
        var job = new PrivacyRetentionJob(factory.Services.GetRequiredService<IDataSourceProvider>(), TimeProvider.System, PrivacyRetentionPolicy.Default);
        (await job.RunAsync(CancellationToken.None)).ComplaintsCleared.Should().Be(1);
        (await db.AsMasterAsync("SELECT description IS NULL AND business_answer IS NULL AND erased_at IS NOT NULL FROM marketplace.complaints WHERE organization_id = $1 AND id = $2", businessId, complaintId)).Should().Be(true);
        (await db.AsMasterAsync("SELECT outcome FROM marketplace.complaints WHERE organization_id = $1 AND id = $2", businessId, complaintId)).Should().Be("warning");
    }

    [Fact]
    public async Task ALicence_IsSubmittedEncrypted_ApprovedByTheOperator_GivesTheBadge_AndExpiresInTheDailyRun()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (business, businessId, slug) = await PublishedBusinessAsync(db, client, "owner", "חשמל השרון", approved: true);
        await RegisterOperatorAsync(db, "kris");

        // 1. Without a licensed trade there is nothing to submit and R-1 is unaffected.
        (await SendAsync(client, HttpMethod.Get, $"{business}/business/licences", Customer("owner"))).GetProperty("items").GetArrayLength().Should().Be(0);

        // 2. With a licensed trade the business drops out of the directory (R-1, the licence switch is on by default).
        var withTrade = await SendAsync(client, HttpMethod.Put, $"{business}/business/trades", Customer("owner"), new { tradeIds = new[] { Electrical } });
        withTrade.GetProperty("listing").GetProperty("missing").EnumerateArray().Select(m => m.GetString()).Should().Contain("licence");
        (await RawAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{slug}", token: null)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        var list = await SendAsync(client, HttpMethod.Get, $"{business}/business/licences", Customer("owner"));
        list.GetProperty("requiredForListing").GetBoolean().Should().BeTrue();
        list.GetProperty("items").EnumerateArray().Single().GetProperty("licence").ValueKind.Should().Be(JsonValueKind.Null);

        // 3. Validation, then a real submission: the number is encrypted, the owner sees it masked.
        var today = DateTime.UtcNow.Date;
        string Day(int days) => today.AddDays(days).ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);
        var body = new { tradeId = Electrical, licenceType = "רישיון חשמלאי", number = "40123", holderName = "דנה כהן", expiresOn = Day(200) };
        await ProblemAsync(client, HttpMethod.Post, $"{business}/business/licences", Customer("owner"), body with { number = "1" }, HttpStatusCode.BadRequest, "licence.number_invalid");
        await ProblemAsync(client, HttpMethod.Post, $"{business}/business/licences", Customer("owner"), body with { expiresOn = Day(-2) }, HttpStatusCode.BadRequest, "licence.expired");
        await ProblemAsync(client, HttpMethod.Post, $"{business}/business/licences", Customer("owner"), body with { tradeId = AirConditioning }, HttpStatusCode.BadRequest, "licence.trade_invalid");
        var submitted = await SendAsync(client, HttpMethod.Post, $"{business}/business/licences", Customer("owner"), body);
        submitted.GetProperty("licence").GetProperty("status").GetString().Should().Be("pending");
        submitted.GetProperty("licence").GetProperty("numberMasked").GetString().Should().StartWith("•").And.NotContain("40123");
        submitted.ToString().Should().NotContain("40123");
        var stored = (byte[])(await db.AsMasterAsync("SELECT number_enc FROM marketplace.business_licences WHERE organization_id = $1", businessId))!;
        System.Text.Encoding.UTF8.GetString(stored).Should().NotContain("40123");
        (await RawAsync(client, HttpMethod.Get, $"{business}/business/licences", Customer("yossi"))).StatusCode.Should().BeOneOf(HttpStatusCode.Forbidden, HttpStatusCode.NotFound);

        // 4. The operator sees it in the verification queue and opens it (decrypted, audited, with the manual-check hint).
        (await RawAsync(client, HttpMethod.Get, $"/api/v1/platform/marketplace/verifications/{businessId}/licences", Customer("owner"))).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        var cases = await SendAsync(client, HttpMethod.Get, $"/api/v1/platform/marketplace/verifications/{businessId}/licences", Operator("kris"));
        var opened = cases.GetProperty("items").EnumerateArray().Single();
        opened.GetProperty("number").GetString().Should().Be("40123");
        opened.GetProperty("checkUrl").GetString().Should().StartWith("https://");
        (await db.AsMasterAsync("SELECT count(*) FROM audit.audit_events WHERE action = 'business.licence.viewed_by_operator'")).Should().Be(1L);
        var licenceId = opened.GetProperty("id").GetGuid();

        // 5. A rejection needs a reason; the approval lists the business with the badge on the page and the card.
        await ProblemAsync(client, HttpMethod.Post, $"/api/v1/platform/marketplace/verifications/{businessId}/licences/{licenceId}/decision", Operator("kris"), new { decision = "reject" }, HttpStatusCode.BadRequest, "reason.length");
        await SendAsync(client, HttpMethod.Post, $"/api/v1/platform/marketplace/verifications/{businessId}/licences/{licenceId}/decision", Operator("kris"), new { decision = "approve" });
        (await db.AsMasterAsync("SELECT listed FROM marketplace.businesses WHERE organization_id = $1", businessId)).Should().Be(true);
        var page = await SendAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{slug}", token: null);
        var badge = page.GetProperty("licences").EnumerateArray().Single();
        badge.GetProperty("licenceType").GetString().Should().Be("רישיון חשמלאי");
        page.ToString().Should().NotContain("40123").And.NotContain("דנה כהן", "the number and the holder's name are never public");
        var directory = await SendAsync(client, HttpMethod.Get, "/api/v1/public/directory?trade=chashmal", token: null);
        directory.GetProperty("items").EnumerateArray().Single().GetProperty("licenceLabel").GetString().Should().Be("רישיון חשמלאי");

        // 6. The daily run: 30 days before expiry the owner is told once; after expiry the badge goes and the business unlists.
        var dataSources = factory.Services.GetRequiredService<IDataSourceProvider>();
        await db.AsMasterAsync("UPDATE marketplace.business_licences SET expires_on = current_date + 10 WHERE organization_id = $1", businessId);
        (await LicenceExpiry.RunAsync(dataSources, TimeProvider.System, CancellationToken.None)).Should().Be((1, 0));
        (await LicenceExpiry.RunAsync(dataSources, TimeProvider.System, CancellationToken.None)).Should().Be((0, 0), "the notice is sent once");
        (await db.AsMasterAsync("SELECT count(*) FROM notifications.requests WHERE organization_id = $1 AND kind = 'business.licence_expiring'", businessId)).Should().Be(1L);
        await db.AsMasterAsync("UPDATE marketplace.business_licences SET expires_on = current_date - 1 WHERE organization_id = $1", businessId);
        (await LicenceExpiry.RunAsync(dataSources, TimeProvider.System, CancellationToken.None)).Should().Be((0, 1));
        (await db.AsMasterAsync("SELECT status FROM marketplace.business_licences WHERE organization_id = $1", businessId)).Should().Be("expired");
        (await db.AsMasterAsync("SELECT listed FROM marketplace.businesses WHERE organization_id = $1", businessId)).Should().Be(false);
        (await RawAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{slug}", token: null)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await db.AsMasterAsync("SELECT count(*) FROM notifications.requests WHERE organization_id = $1 AND kind = 'business.licence_expired'", businessId)).Should().Be(1L);
    }

    /// <summary>A customer token with a sign-in a minute old: the export routes ask for a recent sign-in.</summary>
    private string RecentCustomer(string subject)
    {
        var now = DateTime.UtcNow;
        return new Microsoft.IdentityModel.JsonWebTokens.JsonWebTokenHandler().CreateToken(new Microsoft.IdentityModel.Tokens.SecurityTokenDescriptor
        {
            Issuer = CustomerIssuer,
            Subject = new System.Security.Claims.ClaimsIdentity(
            [
                new System.Security.Claims.Claim("sub", subject),
                new System.Security.Claims.Claim("username", subject),
                new System.Security.Claims.Claim("token_use", "access"),
                new System.Security.Claims.Claim("client_id", "customer-client"),
                new System.Security.Claims.Claim("auth_time", new DateTimeOffset(now.AddMinutes(-1)).ToUnixTimeSeconds().ToString(System.Globalization.CultureInfo.InvariantCulture)),
            ]),
            NotBefore = now.AddMinutes(-1),
            IssuedAt = now.AddMinutes(-1),
            Expires = now.AddMinutes(10),
            SigningCredentials = new Microsoft.IdentityModel.Tokens.SigningCredentials(new Microsoft.IdentityModel.Tokens.RsaSecurityKey(rsa) { KeyId = "test-key" }, Microsoft.IdentityModel.Tokens.SecurityAlgorithms.RsaSha256),
        });
    }
}
