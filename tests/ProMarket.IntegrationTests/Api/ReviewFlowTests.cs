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
using Xunit;

namespace ProMarket.IntegrationTests.Api;

/// <summary>
/// Reviews and trust (docs/55, task M-8) through the real API host and a migrated PostgreSQL 18: a review request and
/// its link, the customer writing with the phone it was sent to, the public reviews and rating, the business's reply
/// and report, the operator's moderation and verification queues, and one business never seeing another's reviews.
/// Fictional businesses and people only.
/// </summary>
public sealed class ReviewFlowTests(PostgresFixture postgres) : IClassFixture<PostgresFixture>, IDisposable
{
    private const string CustomerIssuer = "https://cognito-idp.eu-central-1.amazonaws.com/eu-central-1_Customers";
    private const string OperatorIssuer = "https://cognito-idp.eu-central-1.amazonaws.com/eu-central-1_Operators";
    private const string AirConditioning = "00000000-0000-7000-8000-00000000c001";
    private const string Electrical = "00000000-0000-7000-8000-00000000c003";
    private const string Raanana = "00000000-0000-7000-8000-00000000d001";
    private const string Phone = "050-111-2233";

    private readonly RSA rsa = RSA.Create(2048);

    public void Dispose() => rsa.Dispose();

    [Fact]
    public async Task AReviewRequest_ToAPublishedReview_Reply_Report_AndModeration_EndToEnd()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (business, businessId, slug) = await PublishedBusinessAsync(db, client, "owner", "מיזוג השרון");
        await RegisterOperatorAsync(db, "kris");

        // 1. The owner makes a link for a past customer's phone; the phone is kept only as a hash and its last 4.
        var created = await SendAsync(client, HttpMethod.Post, $"{business}/business/review-requests", Customer("owner"), new { phone = Phone, customerName = "דנה מהקומה השלישית" }, HttpStatusCode.Created);
        var link = created.GetProperty("link").GetString()!;
        link.Should().StartWith("http://localhost:5174/r#");
        var token = link.Split('#')[^1];
        created.GetProperty("request").GetProperty("phoneLast4").GetString().Should().Be("2233");
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.review_requests WHERE phone_last4 = '2233' AND phone_hash IS NOT NULL AND token_hash IS NOT NULL")).Should().Be(1L);
        (await RawAsync(client, HttpMethod.Post, $"{business}/business/review-requests", Customer("owner"), new { phone = "0501112233" }))
            .StatusCode.Should().Be(HttpStatusCode.Conflict, "one open link per phone");
        await ProblemAsync(client, HttpMethod.Post, $"{business}/business/review-requests", Customer("owner"), new { phone = "12" }, HttpStatusCode.BadRequest, "phone.invalid");

        // 2. Anyone opens the link's preview; a bad token is 404.
        var preview = await SendAsync(client, HttpMethod.Post, "/api/v1/public/review-links/preview", token: null, new { token });
        preview.GetProperty("businessSlug").GetString().Should().Be(slug);
        preview.GetProperty("businessName").GetString().Should().Be("מיזוג השרון");
        preview.GetProperty("needsPhone").GetBoolean().Should().BeTrue();
        await ProblemAsync(client, HttpMethod.Post, "/api/v1/public/review-links/preview", null, new { token = new string('x', 43) }, HttpStatusCode.NotFound, "review_request.not_found");

        // 3. The customer signs in; no name yet, then another phone: both refused, the link stays usable.
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("dana"));
        var review = new { token, phone = "+972 50 111 2233", scoreQuality = 5, scorePrice = 4, scoreTime = 5, scoreAttitude = 4, text = "  הגיעו בזמן ועבדו נקי  " };
        await ProblemAsync(client, HttpMethod.Post, "/api/v1/reviews", Customer("dana"), review, HttpStatusCode.BadRequest, "review.name_required");
        await SendAsync(client, HttpMethod.Patch, "/api/v1/me", Customer("dana"), new { displayName = "דנה כהן" });
        await ProblemAsync(client, HttpMethod.Post, "/api/v1/reviews", Customer("dana"), review with { phone = "0509999999" }, HttpStatusCode.Forbidden, "review_request.phone_mismatch");
        await ProblemAsync(client, HttpMethod.Post, "/api/v1/reviews", Customer("dana"), review with { scoreTime = 6 }, HttpStatusCode.BadRequest, "review.score_invalid");
        (await RawAsync(client, HttpMethod.Post, "/api/v1/reviews", token: null, review)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        await ProblemAsync(client, HttpMethod.Post, "/api/v1/reviews", Customer("owner"), review, HttpStatusCode.Forbidden, "review.own_business");

        // 4. With the right phone: published, the link is used up.
        var written = await SendAsync(client, HttpMethod.Post, "/api/v1/reviews", Customer("dana"), review, HttpStatusCode.Created);
        written.GetProperty("businessSlug").GetString().Should().Be(slug);
        var reviewId = written.GetProperty("reviewId").GetGuid();
        await ProblemAsync(client, HttpMethod.Post, "/api/v1/reviews", Customer("dana"), review, HttpStatusCode.Gone, "review_request.used");
        await ProblemAsync(client, HttpMethod.Post, "/api/v1/public/review-links/preview", null, new { token }, HttpStatusCode.Gone, "review_request.used");

        // 5. The public reviews: first name and initial, the rating, public keys only, no phone and no label.
        var publicResponse = await RawAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{slug}/reviews", token: null);
        var publicText = await publicResponse.Content.ReadAsStringAsync();
        publicResponse.StatusCode.Should().Be(HttpStatusCode.OK, publicText);
        publicResponse.Headers.CacheControl!.ToString().Should().Be("public, max-age=60");
        var page = JsonSerializer.Deserialize<JsonElement>(publicText);
        page.GetProperty("rating").GetProperty("count").GetInt32().Should().Be(1);
        page.GetProperty("rating").GetProperty("overall").GetDecimal().Should().Be(4.5m);
        var item = page.GetProperty("items")[0];
        item.EnumerateObject().Select(p => p.Name).Should().BeEquivalentTo("id", "reviewerName", "invited", "scores", "text", "createdAt", "reply");
        item.GetProperty("reviewerName").GetString().Should().Be("דנה כ׳");
        item.GetProperty("invited").GetBoolean().Should().BeTrue();
        item.GetProperty("text").GetString().Should().Be("הגיעו בזמן ועבדו נקי");
        publicText.Should().NotContain("2233").And.NotContain("כהן").And.NotContain("הקומה").And.NotContain(businessId.ToString()).And.NotContain("dana");
        var businessPage = await SendAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{slug}", token: null);
        businessPage.GetProperty("rating").GetProperty("count").GetInt32().Should().Be(1);

        // 6. The owner reads, replies once; an admin cannot; the audit has no text.
        await JoinByInvitationAsync(client, business, "owner", "noa", "admin");
        (await RawAsync(client, HttpMethod.Get, $"{business}/business/reviews", Customer("noa"))).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        var mine = await SendAsync(client, HttpMethod.Get, $"{business}/business/reviews", Customer("owner"));
        mine.GetProperty("items")[0].GetProperty("status").GetString().Should().Be("published");
        var replied = await SendAsync(client, HttpMethod.Post, $"{business}/business/reviews/{reviewId}/reply", Customer("owner"), new { text = "תודה רבה דנה!" });
        replied.GetProperty("reply").GetProperty("text").GetString().Should().Be("תודה רבה דנה!");
        await ProblemAsync(client, HttpMethod.Post, $"{business}/business/reviews/{reviewId}/reply", Customer("owner"), new { text = "שוב" }, HttpStatusCode.Conflict, "review.already_replied");
        var audit = (string)(await db.AsMasterAsync("SELECT string_agg(action || ' ' || coalesce(data::text, ''), ' | ') FROM audit.audit_events WHERE organization_id = $1 AND action LIKE 'review%'", businessId))!;
        audit.Should().Contain("review_request.created").And.Contain("review.published").And.Contain("review.replied").And.NotContain("נקי").And.NotContain("תודה");

        // 7. The business reports it (abuse): it stays visible; a customer reports personal data: it is held at once.
        var reported = await SendAsync(client, HttpMethod.Post, $"{business}/business/reviews/{reviewId}/reports", Customer("owner"), new { reason = "abuse", note = "לא היה לקוח שלנו" });
        reported.GetProperty("reportedByBusiness").GetBoolean().Should().BeTrue();
        reported.GetProperty("status").GetString().Should().Be("published");
        await ProblemAsync(client, HttpMethod.Post, $"{business}/business/reviews/{reviewId}/reports", Customer("owner"), new { reason = "abuse" }, HttpStatusCode.Conflict, "review.already_reported");
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("yossi"));
        (await RawAsync(client, HttpMethod.Post, $"/api/v1/businesses/{slug}/reviews/{reviewId}/reports", Customer("yossi"), new { reason = "personal_data" })).StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await SendAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{slug}/reviews", token: null)).GetProperty("items").GetArrayLength().Should().Be(0);
        (await db.AsMasterAsync("SELECT rating_count FROM marketplace.directory_entries WHERE organization_id = $1", businessId)).Should().Be(0, "a held review leaves the directory's rating");

        // 8. The operator's queue: the review with both reports; publish closes them and restores it.
        (await RawAsync(client, HttpMethod.Get, "/api/v1/platform/marketplace/review-reports", Customer("owner"))).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        var queue = await SendAsync(client, HttpMethod.Get, "/api/v1/platform/marketplace/review-reports", Operator("kris"));
        var queued = queue.GetProperty("items").EnumerateArray().Single();
        queued.GetProperty("status").GetString().Should().Be("held");
        queued.GetProperty("reports").EnumerateArray().Select(r => r.GetProperty("reason").GetString()).Should().Equal("abuse", "personal_data");
        var kept = await SendAsync(client, HttpMethod.Post, $"/api/v1/platform/marketplace/reviews/{reviewId}/decision", Operator("kris"), new { decision = "publish" });
        kept.GetProperty("status").GetString().Should().Be("published");
        (await db.AsMasterAsync("SELECT rating_count FROM marketplace.directory_entries WHERE organization_id = $1", businessId)).Should().Be(1, "published again, it counts at once");
        (await SendAsync(client, HttpMethod.Get, "/api/v1/platform/marketplace/review-reports", Operator("kris"))).GetProperty("items").GetArrayLength().Should().Be(0);
        var hidden = await SendAsync(client, HttpMethod.Post, $"/api/v1/platform/marketplace/reviews/{reviewId}/decision", Operator("kris"), new { decision = "hide" });
        hidden.GetProperty("status").GetString().Should().Be("hidden_by_operator");
        (await db.AsMasterAsync("SELECT rating_count FROM marketplace.directory_entries WHERE organization_id = $1", businessId)).Should().Be(0);
        var empty = await SendAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{slug}/reviews", token: null);
        empty.GetProperty("items").GetArrayLength().Should().Be(0);
        empty.GetProperty("rating").GetProperty("count").GetInt32().Should().Be(0);
        empty.GetProperty("rating").GetProperty("overall").ValueKind.Should().Be(JsonValueKind.Null);
        (await db.AsMasterAsync("SELECT count(*) FROM audit.audit_events WHERE actor_type = 'operator' AND action = 'review.moderated'")).Should().Be(2L);

        // 9. Rule R-4: the same phone cannot get a new link within 90 days of its review.
        await ProblemAsync(client, HttpMethod.Post, $"{business}/business/review-requests", Customer("owner"), new { phone = Phone }, HttpStatusCode.Conflict, "review_request.recently_reviewed");
        var requests = await SendAsync(client, HttpMethod.Get, $"{business}/business/review-requests", Customer("owner"));
        requests.GetProperty("sentInWindow").GetInt32().Should().Be(1);
        requests.GetProperty("items")[0].GetProperty("usedAt").ValueKind.Should().NotBe(JsonValueKind.Null);

        // 10. Deleting the account keeps the review as a former customer's.
        await db.AsMasterAsync("DELETE FROM identity.external_identities WHERE user_account_id = (SELECT customer_account_id FROM marketplace.reviews WHERE id = $1)", reviewId);
        await db.AsMasterAsync("DELETE FROM identity.user_accounts WHERE id = (SELECT customer_account_id FROM marketplace.reviews WHERE id = $1)", reviewId);
        (await db.AsMasterAsync("SELECT coalesce(reviewer_name, 'former') FROM marketplace.reviews WHERE id = $1", reviewId)).Should().Be("former");
    }

    [Fact]
    public async Task APhoneLink_MatchesTheAccountsVerifiedPhone_WithoutTyping()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (business, _, _) = await PublishedBusinessAsync(db, client, "owner", "מיזוג השרון");
        var token = (await SendAsync(client, HttpMethod.Post, $"{business}/business/review-requests", Customer("owner"), new { phone = Phone }, HttpStatusCode.Created))
            .GetProperty("link").GetString()!.Split('#')[^1];
        var review = new { token, phone = (string?)null, scoreQuality = 5, scorePrice = 5, scoreTime = 5, scoreAttitude = 5, text = (string?)null };

        // An email-only account must type the phone; an account whose verified phone is another number is refused.
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("dana"));
        await SendAsync(client, HttpMethod.Patch, "/api/v1/me", Customer("dana"), new { displayName = "דנה כהן" });
        await ProblemAsync(client, HttpMethod.Post, "/api/v1/reviews", Customer("dana"), review, HttpStatusCode.BadRequest, "phone.invalid");
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("tal"));
        await SendAsync(client, HttpMethod.Patch, "/api/v1/me", Customer("tal"), new { displayName = "טל לוי" });
        await db.AsMasterAsync("UPDATE identity.user_accounts SET phone_e164 = '+972509999999', phone_verified_at = now() WHERE email = 'tal@example.com'");
        await ProblemAsync(client, HttpMethod.Post, "/api/v1/reviews", Customer("tal"), review, HttpStatusCode.Forbidden, "review_request.phone_mismatch");

        // The account whose verified phone the link was sent to writes without typing it.
        await db.AsMasterAsync("UPDATE identity.user_accounts SET phone_e164 = '+972501112233', phone_verified_at = now() WHERE email = 'dana@example.com'");
        await SendAsync(client, HttpMethod.Post, "/api/v1/reviews", Customer("dana"), review, HttpStatusCode.Created);
    }

    [Fact]
    public async Task AForwardedLink_DoesNotOpenForAnotherAccount_ThatTypesTheVerifiedPhone_AndGuessesAreLimited()
    {
        // SEC-1 F-3: knowing the number is not enough once that number signs in to its own account.
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (business, _, _) = await PublishedBusinessAsync(db, client, "owner", "מיזוג השרון");
        var token = (await SendAsync(client, HttpMethod.Post, $"{business}/business/review-requests", Customer("owner"), new { phone = Phone }, HttpStatusCode.Created))
            .GetProperty("link").GetString()!.Split('#')[^1];
        var review = new { token, phone = Phone, scoreQuality = 1, scorePrice = 1, scoreTime = 1, scoreAttitude = 1, text = (string?)null };

        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("dana"));
        await SendAsync(client, HttpMethod.Patch, "/api/v1/me", Customer("dana"), new { displayName = "דנה כהן" });
        await db.AsMasterAsync("UPDATE identity.user_accounts SET phone_e164 = '+972501112233', phone_verified_at = now() WHERE email = 'dana@example.com'");
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("tal"));
        await SendAsync(client, HttpMethod.Patch, "/api/v1/me", Customer("tal"), new { displayName = "טל לוי" });

        // Tal got the forwarded link and types Dana's number: refused, as for a wrong number.
        await ProblemAsync(client, HttpMethod.Post, "/api/v1/reviews", Customer("tal"), review, HttpStatusCode.Forbidden, "review_request.phone_mismatch");

        // Guessing the number from many accounts stops at the link's hourly limit, before any rule runs.
        for (var i = 0; i < 9; i++)
        {
            var guesser = $"guess{i}";
            await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer(guesser));
            (await RawAsync(client, HttpMethod.Post, "/api/v1/reviews", Customer(guesser), review with { phone = $"05099999{i:D2}" })).StatusCode
                .Should().NotBe(HttpStatusCode.Created);
        }

        await ProblemAsync(client, HttpMethod.Post, "/api/v1/reviews", Customer("dana"), review, (HttpStatusCode)429, "rate_limited");
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.reviews")).Should().Be(0L);
    }

    [Fact]
    public async Task OneBusiness_NeverSeesOrAnswersAnothersReviews()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (businessA, businessAId, _) = await PublishedBusinessAsync(db, client, "owner-a", "מיזוג אלון");
        var (businessB, _, slugB) = await PublishedBusinessAsync(db, client, "owner-b", "מיזוג ברק");
        var reviewId = await ReviewAsync(client, businessB, "owner-b", "rina", "רינה לוי");

        (await SendAsync(client, HttpMethod.Get, $"{businessA}/business/reviews", Customer("owner-a"))).GetProperty("items").GetArrayLength().Should().Be(0);
        (await RawAsync(client, HttpMethod.Get, $"{businessB}/business/reviews", Customer("owner-a"))).StatusCode.Should().Be(HttpStatusCode.NotFound);
        await ProblemAsync(client, HttpMethod.Post, $"{businessA}/business/reviews/{reviewId}/reply", Customer("owner-a"), new { text = "לא שלי" }, HttpStatusCode.NotFound, "review.not_found");
        await ProblemAsync(client, HttpMethod.Post, $"{businessA}/business/reviews/{reviewId}/reports", Customer("owner-a"), new { reason = "abuse" }, HttpStatusCode.NotFound, "review.not_found");
        (await SendAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{slugB}/reviews", token: null)).GetProperty("items").GetArrayLength().Should().Be(1);

        // In the database: the app role in A's tenant sees none of B's reviews or requests and cannot write one.
        await using var unitOfWork = await UnitOfWork.BeginAsync(db, DatabaseRole.Application, Guid.CreateVersion7(), businessAId, CancellationToken.None);
        await using (var read = unitOfWork.Command("SELECT (SELECT count(*) FROM marketplace.reviews) + (SELECT count(*) FROM marketplace.review_requests)"))
        {
            (await read.ExecuteScalarAsync()).Should().Be(0L);
        }

        await using var write = unitOfWork.Command("UPDATE marketplace.reviews SET text = 'x' WHERE id = $1", reviewId);
        (await write.ExecuteNonQueryAsync()).Should().Be(0);

        // The platform role cannot read a request's phone hash or the business's label.
        await using var platform = await UnitOfWork.BeginAsync(db, DatabaseRole.Platform, null, null, CancellationToken.None);
        await using var hash = platform.Command("SELECT phone_hash FROM marketplace.review_requests");
        var denied = () => hash.ExecuteScalarAsync();
        (await denied.Should().ThrowAsync<PostgresException>()).Which.SqlState.Should().Be("42501");
    }

    [Fact]
    public async Task Verification_OwnerSubmits_OperatorOpensAndDecides_AndTheListingFollows()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (business, businessId, slug) = await PublishedBusinessAsync(db, client, "owner", "חשמל השרון", approved: false);
        await SendAsync(client, HttpMethod.Put, $"{business}/business/trades", Customer("owner"), new { tradeIds = new[] { Electrical } });
        await RegisterOperatorAsync(db, "kris");

        var before = await SendAsync(client, HttpMethod.Get, $"{business}/business/verification", Customer("owner"));
        before.GetProperty("status").GetString().Should().Be("pending");
        before.GetProperty("licenceRequired").GetBoolean().Should().BeTrue();
        before.GetProperty("registrationNumberMasked").ValueKind.Should().Be(JsonValueKind.Null);

        // A licensed trade needs the licence; bad numbers are 400.
        await ProblemAsync(client, HttpMethod.Post, $"{business}/business/verification", Customer("owner"), new { registrationNumber = "123456782" }, HttpStatusCode.BadRequest, "verification.licence_required");
        await ProblemAsync(client, HttpMethod.Post, $"{business}/business/verification", Customer("owner"), new { registrationNumber = "12a" }, HttpStatusCode.BadRequest, "verification.registration_invalid");
        // A typing mistake (wrong check digit) is refused with a stable code and never reaches the operator's queue.
        await ProblemAsync(client, HttpMethod.Post, $"{business}/business/verification", Customer("owner"), new { registrationNumber = "123456789", licenceNumber = "40123" }, HttpStatusCode.BadRequest, "verification.registration_check_digit");
        var submitted = await SendAsync(client, HttpMethod.Post, $"{business}/business/verification", Customer("owner"), new { registrationNumber = "51-234567-9", licenceNumber = "40123" });
        submitted.GetProperty("registrationNumberMasked").GetString().Should().Be("•••••");
        submitted.GetProperty("submittedAt").ValueKind.Should().NotBe(JsonValueKind.Null);
        submitted.ToString().Should().NotContain("512345679");

        // Encrypted at rest: no plain number in the row.
        var stored = (byte[])(await db.AsMasterAsync("SELECT registration_number_enc FROM marketplace.businesses WHERE organization_id = $1", businessId))!;
        System.Text.Encoding.UTF8.GetString(stored).Should().NotContain("512345679");

        // The operator's queue lists it without numbers; opening the case shows them and is audited.
        var queue = await SendAsync(client, HttpMethod.Get, "/api/v1/platform/marketplace/verifications", Operator("kris"));
        var queued = queue.GetProperty("items").EnumerateArray().Single();
        queued.GetProperty("slug").GetString().Should().Be(slug);
        queued.GetProperty("licenceRequired").GetBoolean().Should().BeTrue();
        queued.ToString().Should().NotContain("512345679");
        var opened = await SendAsync(client, HttpMethod.Get, $"/api/v1/platform/marketplace/verifications/{businessId}", Operator("kris"));
        opened.GetProperty("registrationNumber").GetString().Should().Be("512345679");
        opened.GetProperty("licenceNumber").GetString().Should().Be("40123");
        (await db.AsMasterAsync("SELECT count(*) FROM audit.audit_events WHERE action = 'business.verification.viewed_by_operator' AND actor_type = 'operator'")).Should().Be(1L);

        // Approve: listed at once and the public page is there; suspend: gone at once. Reject needs a reason.
        await ProblemAsync(client, HttpMethod.Post, $"/api/v1/platform/marketplace/verifications/{businessId}/decision", Operator("kris"), new { decision = "reject" }, HttpStatusCode.BadRequest, "reason.length");
        var approved = await SendAsync(client, HttpMethod.Post, $"/api/v1/platform/marketplace/verifications/{businessId}/decision", Operator("kris"), new { decision = "approve" });
        approved.GetProperty("status").GetString().Should().Be("approved");
        (await db.AsMasterAsync("SELECT listed FROM marketplace.businesses WHERE organization_id = $1", businessId)).Should().Be(true);
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.directory_entries WHERE organization_id = $1", businessId)).Should().Be(1L, "the directory follows the approval at once");
        (await RawAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{slug}", token: null)).StatusCode.Should().Be(HttpStatusCode.OK);
        await ProblemAsync(client, HttpMethod.Post, $"{business}/business/verification", Customer("owner"), new { registrationNumber = "512345679", licenceNumber = "40123" }, HttpStatusCode.Conflict, "verification.already_approved");

        await SendAsync(client, HttpMethod.Post, $"/api/v1/platform/marketplace/verifications/{businessId}/decision", Operator("kris"), new { decision = "suspend", reason = "תלונות חוזרות של לקוחות" });
        (await db.AsMasterAsync("SELECT listed FROM marketplace.businesses WHERE organization_id = $1", businessId)).Should().Be(false);
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.directory_entries WHERE organization_id = $1", businessId)).Should().Be(0L, "and the suspension at once");
        (await RawAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{slug}", token: null)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        var after = await SendAsync(client, HttpMethod.Get, $"{business}/business/verification", Customer("owner"));
        after.GetProperty("status").GetString().Should().Be("suspended");
        after.GetProperty("note").GetString().Should().Be("תלונות חוזרות של לקוחות");
    }

    [Fact]
    public async Task AReviewWithAPhoneNumberOrALink_IsHeldForTheOperator_NotPublished()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (business, businessId, slug) = await PublishedBusinessAsync(db, client, "owner", "מיזוג השרון");
        await RegisterOperatorAsync(db, "kris");

        // A clean review is published at once; the pre-screen leaves it alone.
        var clean = await ReviewAsync(client, business, "owner", "dana", "דנה כהן");
        (await db.AsMasterAsync("SELECT status FROM marketplace.reviews WHERE id = $1", clean)).Should().Be("published");
        (await SendAsync(client, HttpMethod.Get, "/api/v1/platform/queue", Operator("kris"))).GetProperty("total").GetInt32().Should().Be(0);

        // A review that leaves a phone number is held: out of the public page and the rating, in the operator's queue.
        var created = await SendAsync(client, HttpMethod.Post, $"{business}/business/review-requests", Customer("owner"), new { phone = "050-222-3344" }, HttpStatusCode.Created);
        var token = created.GetProperty("link").GetString()!.Split('#')[^1];
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("yossi"));
        await SendAsync(client, HttpMethod.Patch, "/api/v1/me", Customer("yossi"), new { displayName = "יוסי לוי" });
        var written = await SendAsync(
            client, HttpMethod.Post, "/api/v1/reviews", Customer("yossi"),
            new { token, phone = "050-222-3344", scoreQuality = 1, scorePrice = 1, scoreTime = 1, scoreAttitude = 1, text = "תתקשרו אלי 054-555-6677 ואספר" },
            HttpStatusCode.Created);
        var heldId = written.GetProperty("reviewId").GetGuid();
        (await db.AsMasterAsync("SELECT status FROM marketplace.reviews WHERE id = $1", heldId)).Should().Be("held");
        (await SendAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{slug}/reviews", token: null)).GetProperty("rating").GetProperty("count").GetInt32().Should().Be(1);
        (await db.AsMasterAsync("SELECT count(*) FROM audit.audit_events WHERE action = 'review.held_by_screen' AND organization_id = $1", businessId)).Should().Be(1L);
        (await db.AsMasterAsync("SELECT data::text FROM audit.audit_events WHERE action = 'review.held_by_screen' AND organization_id = $1", businessId)).Should().NotBeNull().And.Subject.As<string>().Should().NotContain("054");

        var queue = await SendAsync(client, HttpMethod.Get, "/api/v1/platform/queue", Operator("kris"));
        queue.GetProperty("total").GetInt32().Should().Be(1);
        var reviews = queue.GetProperty("items").EnumerateArray().Single(i => i.GetProperty("key").GetString() == "reviews");
        reviews.GetProperty("count").GetInt32().Should().Be(1);
        reviews.GetProperty("oldestAt").ValueKind.Should().NotBe(JsonValueKind.Null);

        // The moderation screen lists it without any report, and the decision publishes it.
        var held = (await SendAsync(client, HttpMethod.Get, "/api/v1/platform/marketplace/review-reports", Operator("kris"))).GetProperty("items").EnumerateArray().Single();
        held.GetProperty("reviewId").GetGuid().Should().Be(heldId);
        held.GetProperty("reports").GetArrayLength().Should().Be(0);
        await SendAsync(client, HttpMethod.Post, $"/api/v1/platform/marketplace/reviews/{heldId}/decision", Operator("kris"), new { decision = "publish" });
        (await SendAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{slug}/reviews", token: null)).GetProperty("rating").GetProperty("count").GetInt32().Should().Be(2);
        (await SendAsync(client, HttpMethod.Get, "/api/v1/platform/queue", Operator("kris"))).GetProperty("total").GetInt32().Should().Be(0);
    }

    [Fact]
    public async Task TheOperatorQueue_CountsEverythingWaitingOnAHuman_AndIsOperatorOnly()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (business, businessId, _) = await PublishedBusinessAsync(db, client, "owner", "חשמל השרון", approved: false);
        await RegisterOperatorAsync(db, "kris");

        // Nothing waits yet (the business is new, not seven days old); every kind is present with a zero.
        var empty = await SendAsync(client, HttpMethod.Get, "/api/v1/platform/queue", Operator("kris"));
        empty.GetProperty("total").GetInt32().Should().Be(0);
        empty.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("key").GetString())
            .Should().Equal("verifications", "reviews", "ideas", "subscriptions", "webhooks", "unlisted");
        (await RawAsync(client, HttpMethod.Get, "/api/v1/platform/queue", Customer("owner"))).StatusCode.Should().NotBe(HttpStatusCode.OK, "customer tokens never read the operator's queue");
        (await RawAsync(client, HttpMethod.Get, "/api/v1/platform/queue", token: null)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);

        // One of each: a verification, an idea, a past-due subscription, a failed webhook, a business unlisted for 8 days.
        await SendAsync(client, HttpMethod.Post, $"{business}/business/verification", Customer("owner"), new { registrationNumber = "123456782" });
        await SendAsync(client, HttpMethod.Post, "/api/v1/me/feature-ideas", Customer("owner"), new { app = "console", kind = "new", title = "רעיון טוב לבדיקה" }, HttpStatusCode.Created);
        await db.AsMasterAsync("UPDATE billing.subscriptions SET state = 'past_due' WHERE organization_id = $1", businessId);
        await db.AsMasterAsync(
            "INSERT INTO billing.webhook_inbox (id, provider, provider_event_id, event_type, received_at, payload, processed_at, error) VALUES ($1, 'fake', 'evt-1', 'payment_failed', now(), '{}'::jsonb, now(), 'no such business')",
            Guid.CreateVersion7());
        await db.AsMasterAsync("UPDATE organizations.organizations SET created_at = now() - interval '8 days' WHERE id = $1", businessId);

        var queue = await SendAsync(client, HttpMethod.Get, "/api/v1/platform/queue", Operator("kris"));
        var counts = queue.GetProperty("items").EnumerateArray().ToDictionary(i => i.GetProperty("key").GetString()!, i => i.GetProperty("count").GetInt32());
        counts.Should().Equal(new Dictionary<string, int>
        {
            ["verifications"] = 1, ["reviews"] = 0, ["ideas"] = 1, ["subscriptions"] = 1, ["webhooks"] = 1, ["unlisted"] = 1
        });
        queue.GetProperty("total").GetInt32().Should().Be(5);
        queue.GetProperty("items").EnumerateArray().Single(i => i.GetProperty("key").GetString() == "unlisted").GetProperty("oldestAt").ValueKind.Should().NotBe(JsonValueKind.Null);
        queue.ToString().Should().NotContain("123456782");
    }

    [Fact]
    public async Task AnInquiryLink_WorksOnlyForItsCustomer_AndIsNotIssuedTwice()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (_, businessId, slug) = await PublishedBusinessAsync(db, client, "owner", "אינסטלציה טל");
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("gil"));
        await SendAsync(client, HttpMethod.Patch, "/api/v1/me", Customer("gil"), new { displayName = "גיל" });
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("other"));
        await SendAsync(client, HttpMethod.Patch, "/api/v1/me", Customer("other"), new { displayName = "אחר" });
        var gil = (Guid)(await db.AsMasterAsync("SELECT user_account_id FROM identity.external_identities WHERE subject = 'gil'"))!;

        var reviews = factory.Services.GetRequiredService<IReviewService>();
        var token = await reviews.IssueForInquiryAsync(businessId, Guid.CreateVersion7(), gil, CancellationToken.None);
        token.Should().NotBeNull();
        (await reviews.IssueForInquiryAsync(businessId, Guid.CreateVersion7(), gil, CancellationToken.None)).Should().BeNull("one open link per customer");

        (await SendAsync(client, HttpMethod.Post, "/api/v1/public/review-links/preview", null, new { token })).GetProperty("needsPhone").GetBoolean().Should().BeFalse();
        var body = new { token, scoreQuality = 4, scorePrice = 4, scoreTime = 4, scoreAttitude = 4 };
        await ProblemAsync(client, HttpMethod.Post, "/api/v1/reviews", Customer("other"), body, HttpStatusCode.Forbidden, "review_request.wrong_account");
        await SendAsync(client, HttpMethod.Post, "/api/v1/reviews", Customer("gil"), body, HttpStatusCode.Created);
        var item = (await SendAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{slug}/reviews", null)).GetProperty("items")[0];
        item.GetProperty("reviewerName").GetString().Should().Be("גיל");
        item.GetProperty("invited").GetBoolean().Should().BeFalse();
        (await reviews.IssueForInquiryAsync(businessId, Guid.CreateVersion7(), gil, CancellationToken.None)).Should().BeNull("reviewed within 90 days");
    }

    private async Task<Guid> ReviewAsync(HttpClient client, string business, string owner, string subject, string name)
    {
        var created = await SendAsync(client, HttpMethod.Post, $"{business}/business/review-requests", Customer(owner), new { phone = Phone }, HttpStatusCode.Created);
        var token = created.GetProperty("link").GetString()!.Split('#')[^1];
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer(subject));
        await SendAsync(client, HttpMethod.Patch, "/api/v1/me", Customer(subject), new { displayName = name });
        var written = await SendAsync(client, HttpMethod.Post, "/api/v1/reviews", Customer(subject), new { token, phone = Phone, scoreQuality = 5, scorePrice = 5, scoreTime = 5, scoreAttitude = 5 }, HttpStatusCode.Created);
        return written.GetProperty("reviewId").GetGuid();
    }

    private async Task<(string Path, Guid Id, string Slug)> PublishedBusinessAsync(MigratedDatabase db, HttpClient client, string owner, string displayName, bool approved = true)
    {
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer(owner));
        var created = await SendAsync(client, HttpMethod.Post, "/api/v1/organizations", Customer(owner), new { displayName, slug = $"biz-{Guid.NewGuid():N}"[..20] }, HttpStatusCode.Created);
        var id = created.GetProperty("id").GetGuid();
        var path = $"/api/v1/organizations/{id}";
        await SendAsync(client, HttpMethod.Put, $"{path}/business/page", Customer(owner), new { about = "עסק לדוגמה" });
        await SendAsync(client, HttpMethod.Put, $"{path}/business/trades", Customer(owner), new { tradeIds = new[] { AirConditioning } });
        if (approved)
        {
            await db.AsMasterAsync("UPDATE marketplace.businesses SET verification_status = 'approved' WHERE organization_id = $1", id);
        }

        var picture = Guid.CreateVersion7();
        await db.AsMasterAsync(
            "INSERT INTO media.media_objects (organization_id, id, purpose, owner_id, status, content_type, declared_bytes, created_by, created_at, updated_at) VALUES ($1, $2, 'studio_cover', $1, 'ready', 'image/webp', 100, $1, now(), now())",
            id,
            picture);
        await db.AsMasterAsync("INSERT INTO marketplace.business_pictures (organization_id, media_id, position) VALUES ($1, $2, 0)", id, picture);
        var page = await SendAsync(client, HttpMethod.Put, $"{path}/business/cities", Customer(owner), new { cityIds = new[] { Raanana } });
        page.GetProperty("listing").GetProperty("listed").GetBoolean().Should().Be(approved);
        return (path, id, page.GetProperty("slug").GetString()!);
    }

    private static Task<object?> RegisterOperatorAsync(MigratedDatabase db, string subject) =>
        db.AsMasterAsync(
            "INSERT INTO platform_admin.operators (id, email, issuer, subject, status, created_at, updated_at) VALUES ($1, $2, $3, $4, 'active', now(), now())",
            Guid.CreateVersion7(),
            $"{subject}@example.com",
            OperatorIssuer,
            subject);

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

    private static async Task ProblemAsync(HttpClient client, HttpMethod method, string path, string? token, object body, HttpStatusCode status, string code)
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
