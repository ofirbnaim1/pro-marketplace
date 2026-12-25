using System.Security.Cryptography;
using Npgsql;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Security;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Marketplace.Domain;
using ProMarket.Platform.Modules.Marketplace.Infrastructure;

namespace ProMarket.Platform.Modules.Marketplace.Application;

/// <summary>A business's rating from its published reviews (docs/55 section 4); null scores when there are none.</summary>
public sealed record RatingView(int Count, decimal? Overall, decimal? Quality, decimal? Price, decimal? Time, decimal? Attitude)
{
    public static readonly RatingView None = new(0, null, null, null, null, null);
}

/// <summary>A review as anyone sees it: the writer's first name and initial only, or null for a former customer.</summary>
public sealed record PublicReviewView(
    Guid Id,
    string? ReviewerName,
    bool Invited,
    ReviewScores Scores,
    string? Text,
    DateTimeOffset CreatedAt,
    string? Reply,
    DateTimeOffset? RepliedAt);

public sealed record PublicReviewPage(RatingView Rating, IReadOnlyList<PublicReviewView> Items, Guid? NextBefore);

/// <summary>A review as its business sees it in the console, with its moderation state.</summary>
public sealed record BusinessReviewView(
    Guid Id,
    string? ReviewerName,
    string Source,
    ReviewScores Scores,
    string? Text,
    string Status,
    DateTimeOffset CreatedAt,
    string? Reply,
    DateTimeOffset? RepliedAt,
    int OpenReports,
    bool ReportedByBusiness);

public sealed record BusinessReviewPage(RatingView Rating, IReadOnlyList<BusinessReviewView> Items, Guid? NextBefore);

/// <summary>A review request in the business's list: its own label for the customer and the phone's last four digits.</summary>
public sealed record ReviewRequestView(
    Guid Id,
    string Source,
    string? CustomerLabel,
    string? PhoneLast4,
    DateTimeOffset SentAt,
    DateTimeOffset ExpiresAt,
    DateTimeOffset? UsedAt);

public sealed record ReviewRequestPage(IReadOnlyList<ReviewRequestView> Items, Guid? NextBefore, int SentInWindow, int WindowLimit);

/// <summary>A new request and its link's token, shown once.</summary>
public sealed record CreatedReviewRequest(ReviewRequestView Request, string Token);

/// <summary>
/// What a review link opens on, before the customer writes. <paramref name="NeedsVerifiedPhone"/>: the link was sent to
/// a phone and only an account that verified that phone by a code may write (docs/55 section 8, decision of 2026-12-25).
/// </summary>
public sealed record ReviewRequestPreview(string BusinessSlug, string BusinessName, bool NeedsPhone, DateTimeOffset ExpiresAt, bool NeedsVerifiedPhone);

/// <summary>
/// How a review link sent to a phone checks the writer (rule R-4, SEC-1 F-4). <see cref="VerifiedOnly"/>: the account's
/// phone verified by a code must be the one the link was sent to; nothing typed counts. <see cref="TypedAllowed"/>: an
/// account without a verified phone may type the number; only for environments where phone sign-in is not available yet.
/// </summary>
public enum ReviewPhoneCheck
{
    VerifiedOnly,
    TypedAllowed
}

/// <summary>A review the customer sends from a link (`/r#<token>`).</summary>
public sealed record ReviewSubmission(string? Token, string? Phone, int? Quality, int? Price, int? Time, int? Attitude, string? Text);

public sealed record WrittenReview(Guid ReviewId, string BusinessSlug, string BusinessName);

/// <summary>
/// Reviews and review requests (docs/55, docs/51 rules R-3 to R-5, task M-8).
///
/// A review comes only through a review link: one the business sends to a past customer's phone, or one issued for a
/// customer who sent it an inquiry (<see cref="IssueForInquiryAsync"/>, called by task M-5). The link's single-use
/// token sits in the URL fragment; a phone link opens only with the phone it was sent to, typed by the customer until
/// phone sign-in (M-6) gives the account a verified phone; where phone sign-in is on, only that verified phone counts
/// (<see cref="ReviewPhoneCheck"/>, decided 2026-12-25). One review per customer per business per 90 days; the
/// business replies once and may report, but never edits or deletes (R-5). Reviews are written inside the business's
/// tenant as the customer's account, so row-level security still holds; the token lookup alone runs as the platform
/// role, which cannot read a phone hash.
/// </summary>
public interface IReviewService
{
    Task<PublicReviewPage?> ListPublicAsync(string slug, Guid? before, int limit, CancellationToken cancellationToken);

    Task<ReviewRequestPreview> PreviewAsync(string? token, CancellationToken cancellationToken);

    Task<WrittenReview> WriteAsync(AccountSnapshot account, string correlationId, ReviewSubmission submission, CancellationToken cancellationToken);

    Task ReportAsCustomerAsync(AccountSnapshot account, string correlationId, string slug, Guid reviewId, string? reason, string? note, CancellationToken cancellationToken);

    Task<BusinessReviewPage> ListForBusinessAsync(TenantContext tenant, Guid? before, int limit, CancellationToken cancellationToken);

    Task<BusinessReviewView> ReplyAsync(TenantContext tenant, Guid reviewId, string? text, CancellationToken cancellationToken);

    Task<BusinessReviewView> ReportAsBusinessAsync(TenantContext tenant, Guid reviewId, string? reason, string? note, CancellationToken cancellationToken);

    Task<ReviewRequestPage> ListRequestsAsync(TenantContext tenant, Guid? before, int limit, CancellationToken cancellationToken);

    Task<CreatedReviewRequest> CreateRequestAsync(TenantContext tenant, string? phone, string? customerLabel, CancellationToken cancellationToken);

    /// <summary>
    /// docs/55 section 3.1, for task M-5: a link for the customer who sent <paramref name="inquiryId"/>, usable only by
    /// that account. Returns the token to put in the message; null when the customer already has an open link or wrote
    /// a review of this business in the last 90 days.
    /// </summary>
    Task<string?> IssueForInquiryAsync(Guid organizationId, Guid inquiryId, Guid customerAccountId, CancellationToken cancellationToken);
}

public sealed class ReviewService(
    IDataSourceProvider dataSources,
    ReviewPhonePepper pepper,
    ReviewPhoneCheck phoneCheck,
    TimeProvider? clock = null) : IReviewService
{
    public const int TokenBytes = 32;

    private const string BusinessReviewColumns =
        """
        r.id, r.reviewer_name, r.source, r.score_quality, r.score_price, r.score_time, r.score_attitude, r.text, r.status,
        r.created_at, r.business_reply, r.business_replied_at,
        (SELECT count(*) FROM marketplace.review_reports p WHERE p.organization_id = r.organization_id AND p.review_id = r.id AND p.decided_at IS NULL)::int,
        EXISTS (SELECT 1 FROM marketplace.review_reports p WHERE p.organization_id = r.organization_id AND p.review_id = r.id AND p.reported_by = 'business' AND p.decided_at IS NULL)
        """;

    private const string RequestColumns = "id, source, customer_label, phone_last4, sent_at, expires_at, used_at";

    private readonly TimeProvider time = clock ?? TimeProvider.System;

    public async Task<PublicReviewPage?> ListPublicAsync(string slug, Guid? before, int limit, CancellationToken cancellationToken)
    {
        limit = Math.Clamp(limit, 1, 50);
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        var business = await PublicBusinessPages.FindPublishedAsync(unitOfWork, slug, cancellationToken);
        if (business is not { } found)
        {
            return null;
        }

        var rating = await RatingAsync(unitOfWork, found.Id, cancellationToken);
        var items = new List<PublicReviewView>();
        await using (var command = unitOfWork.Command(
            """
            SELECT id, reviewer_name, source, score_quality, score_price, score_time, score_attitude, text, created_at,
                   business_reply, business_replied_at
            FROM marketplace.reviews
            WHERE organization_id = $1 AND status = 'published' AND ($2::uuid IS NULL OR id < $2)
            ORDER BY id DESC
            LIMIT $3
            """,
            found.Id,
            before,
            limit + 1))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                items.Add(new PublicReviewView(
                    reader.GetGuid(0),
                    reader.IsDBNull(1) ? null : reader.GetString(1),
                    reader.GetString(2) == "review_request",
                    new ReviewScores(reader.GetInt16(3), reader.GetInt16(4), reader.GetInt16(5), reader.GetInt16(6)),
                    reader.IsDBNull(7) ? null : reader.GetString(7),
                    reader.GetFieldValue<DateTimeOffset>(8),
                    reader.IsDBNull(9) ? null : reader.GetString(9),
                    reader.IsDBNull(10) ? null : reader.GetFieldValue<DateTimeOffset>(10)));
            }
        }

        var page = items.Take(limit).ToList();
        return new PublicReviewPage(rating, page, items.Count > limit ? page[^1].Id : null);
    }

    public async Task<ReviewRequestPreview> PreviewAsync(string? token, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        var link = await FindLinkAsync(unitOfWork, token, cancellationToken);
        RequireOpen(link.UsedAt, link.ExpiresAt);
        var phoneLink = link.Source == "review_request";
        return new ReviewRequestPreview(link.Slug, link.BusinessName, phoneLink, link.ExpiresAt, phoneLink && phoneCheck == ReviewPhoneCheck.VerifiedOnly);
    }

    public async Task<WrittenReview> WriteAsync(AccountSnapshot account, string correlationId, ReviewSubmission submission, CancellationToken cancellationToken)
    {
        var scores = ReviewRules.Scores(submission.Quality, submission.Price, submission.Time, submission.Attitude);
        var text = ReviewRules.Text(submission.Text);

        Link link;
        await using (var lookup = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken))
        {
            link = await FindLinkAsync(lookup, submission.Token, cancellationToken);
        }

        var accountId = account.UserAccountId;
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, accountId, link.OrganizationId, cancellationToken);

        byte[]? phoneHash;
        DateTimeOffset? usedAt;
        DateTimeOffset expiresAt;
        Guid? requestAccount;
        Guid? inquiryId;
        await using (var command = unitOfWork.Command(
            "SELECT phone_hash, used_at, expires_at, customer_account_id, inquiry_id FROM marketplace.review_requests WHERE organization_id = $1 AND id = $2 FOR UPDATE",
            link.OrganizationId,
            link.RequestId))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            if (!await reader.ReadAsync(cancellationToken))
            {
                throw NotFound();
            }

            phoneHash = reader.IsDBNull(0) ? null : reader.GetFieldValue<byte[]>(0);
            usedAt = reader.IsDBNull(1) ? null : reader.GetFieldValue<DateTimeOffset>(1);
            expiresAt = reader.GetFieldValue<DateTimeOffset>(2);
            requestAccount = reader.IsDBNull(3) ? null : reader.GetGuid(3);
            inquiryId = reader.IsDBNull(4) ? null : reader.GetGuid(4);
        }

        RequireOpen(usedAt, expiresAt);
        if (link.Source == "review_request")
        {
            // Rule R-4 (docs/55 section 8, SEC-1 F-4, decided 2026-12-25): where phone sign-in is on, only the account's
            // phone verified by a code counts, so neither a forwarded link nor a second SIM with an email account can
            // write; an account without one verifies it first (`POST /api/v1/me/phone`). Until an environment has phone
            // sign-in, an account without a verified phone may type the number (the job may have been booked on
            // another number of the household); SEC-1 F-3: a typed number that another account has verified belongs
            // to that account. Every refusal is the same `phone_mismatch`, so it says nothing about who has an account.
            var verified = await VerifiedPhoneAsync(unitOfWork, accountId, cancellationToken);
            string phone;
            if (phoneCheck == ReviewPhoneCheck.VerifiedOnly)
            {
                phone = verified ?? throw new DomainRuleViolationException(
                    ViolationKind.Forbidden, "review_request.phone_unverified", "Verify your phone number by a code first.", "phone");
            }
            else
            {
                var typed = !string.IsNullOrWhiteSpace(submission.Phone);
                phone = ReviewRules.Phone(typed ? submission.Phone : verified);
                if (typed && await PhoneOwnerAsync(unitOfWork, phone, cancellationToken) is { } owner && owner != accountId)
                {
                    throw PhoneMismatch();
                }
            }

            var secret = await pepper.RequireAsync(cancellationToken);
            if (phoneHash is null || !CryptographicOperations.FixedTimeEquals(phoneHash, ReviewRules.PhoneHash(secret, link.OrganizationId, phone)))
            {
                throw PhoneMismatch();
            }
        }
        else if (requestAccount != accountId)
        {
            throw new DomainRuleViolationException(ViolationKind.Forbidden, "review_request.wrong_account", "This link belongs to another account.");
        }

        await using (var member = unitOfWork.Command(
            "SELECT 1 FROM organizations.memberships WHERE organization_id = $1 AND user_account_id = $2 AND status <> 'removed' AND role IN ('owner', 'admin', 'staff')",
            link.OrganizationId,
            accountId))
        {
            if (await member.ExecuteScalarAsync(cancellationToken) is not null)
            {
                throw new DomainRuleViolationException(ViolationKind.Forbidden, "review.own_business", "A business's own team cannot review it.");
            }
        }

        string? reviewerName;
        await using (var name = unitOfWork.Command("SELECT display_name FROM identity.user_accounts WHERE id = $1", accountId))
        {
            reviewerName = ReviewRules.PublicName(await name.ExecuteScalarAsync(cancellationToken) as string);
        }

        if (reviewerName is null)
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "review.name_required", "Add your name to your account first.", "displayName");
        }

        await LockCustomerAsync(unitOfWork, link.OrganizationId, accountId, cancellationToken);
        var now = time.GetUtcNow();
        if (await ReviewedSinceAsync(unitOfWork, link.OrganizationId, accountId, now - ReviewRules.ReviewInterval, cancellationToken))
        {
            throw new DomainRuleViolationException(ViolationKind.Conflict, "review.too_soon", "You already reviewed this business in the last 90 days.");
        }

        var reviewId = Guid.CreateVersion7();
        await using (var insert = unitOfWork.Command(
            """
            INSERT INTO marketplace.reviews (organization_id, id, customer_account_id, reviewer_name, source, request_id, inquiry_id,
                score_quality, score_price, score_time, score_attitude, text, created_at, created_on, updated_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, ($13 AT TIME ZONE 'UTC')::date, $13)
            """,
            link.OrganizationId,
            reviewId,
            accountId,
            reviewerName,
            link.Source,
            link.RequestId,
            inquiryId,
            (short)scores.Quality,
            (short)scores.Price,
            (short)scores.Time,
            (short)scores.Attitude,
            text,
            now))
        {
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }

        await using (var use = unitOfWork.Command(
            "UPDATE marketplace.review_requests SET used_at = $3 WHERE organization_id = $1 AND id = $2",
            link.OrganizationId,
            link.RequestId,
            now))
        {
            await use.ExecuteNonQueryAsync(cancellationToken);
        }

        await AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(link.OrganizationId, "user", accountId, "review.published", "review", reviewId, correlationId, new { source = link.Source, overall = scores.Overall, withText = text is not null }),
            cancellationToken);

        // The directory's rating and rank follow the new review at once (docs/54 section 4).
        await DirectoryIndex.RefreshAsync(unitOfWork, link.OrganizationId, now, cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return new WrittenReview(reviewId, link.Slug, link.BusinessName);
    }

    public async Task ReportAsCustomerAsync(AccountSnapshot account, string correlationId, string slug, Guid reviewId, string? reason, string? note, CancellationToken cancellationToken)
    {
        var cleanReason = ReviewRules.Reason(reason);
        var cleanNote = ReviewRules.Note(note);
        Guid organizationId;
        await using (var lookup = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken))
        {
            organizationId = (await PublicBusinessPages.FindPublishedAsync(lookup, slug, cancellationToken))?.Id ?? throw ReviewNotFound();
        }

        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, account.UserAccountId, organizationId, cancellationToken);
        var status = await LockReviewAsync(unitOfWork, organizationId, reviewId, cancellationToken);
        if (status != "published")
        {
            throw ReviewNotFound();
        }

        await using (var open = unitOfWork.Command(
            "SELECT 1 FROM marketplace.review_reports WHERE organization_id = $1 AND review_id = $2 AND reporter_account_id = $3 AND decided_at IS NULL",
            organizationId,
            reviewId,
            account.UserAccountId))
        {
            if (await open.ExecuteScalarAsync(cancellationToken) is not null)
            {
                throw AlreadyReported();
            }
        }

        await AddReportAsync(unitOfWork, organizationId, reviewId, status, cleanReason, cleanNote, "customer", account.UserAccountId, cancellationToken);
        await AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(organizationId, "user", account.UserAccountId, "review.reported", "review", reviewId, correlationId, new { reason = cleanReason, by = "customer" }),
            cancellationToken);

        // A report for personal data holds the review, which leaves the rating until an operator decides.
        await DirectoryIndex.RefreshAsync(unitOfWork, organizationId, time.GetUtcNow(), cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
    }

    public async Task<BusinessReviewPage> ListForBusinessAsync(TenantContext tenant, Guid? before, int limit, CancellationToken cancellationToken)
    {
        RequireReviews(tenant);
        limit = Math.Clamp(limit, 1, 50);
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        var rating = await RatingAsync(unitOfWork, tenant.OrganizationId, cancellationToken);
        var items = new List<BusinessReviewView>();
        await using (var command = unitOfWork.Command(
            $"""
            SELECT {BusinessReviewColumns}
            FROM marketplace.reviews r
            WHERE r.organization_id = $1 AND ($2::uuid IS NULL OR r.id < $2)
            ORDER BY r.id DESC
            LIMIT $3
            """,
            tenant.OrganizationId,
            before,
            limit + 1))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                items.Add(ReadBusinessReview(reader));
            }
        }

        var page = items.Take(limit).ToList();
        return new BusinessReviewPage(rating, page, items.Count > limit ? page[^1].Id : null);
    }

    public async Task<BusinessReviewView> ReplyAsync(TenantContext tenant, Guid reviewId, string? text, CancellationToken cancellationToken)
    {
        RequireReviews(tenant);
        var reply = ReviewRules.Reply(text);
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        await LockReviewAsync(unitOfWork, tenant.OrganizationId, reviewId, cancellationToken);
        await using (var update = unitOfWork.Command(
            """
            UPDATE marketplace.reviews SET business_reply = $3, business_replied_at = $4, updated_at = $4
            WHERE organization_id = $1 AND id = $2 AND business_reply IS NULL
            """,
            tenant.OrganizationId,
            reviewId,
            reply,
            time.GetUtcNow()))
        {
            if (await update.ExecuteNonQueryAsync(cancellationToken) == 0)
            {
                throw new DomainRuleViolationException(ViolationKind.Conflict, "review.already_replied", "The business already replied to this review.");
            }
        }

        await AuditAsync(unitOfWork, tenant, "review.replied", reviewId, null, cancellationToken);
        var view = await ReadBusinessReviewAsync(unitOfWork, tenant.OrganizationId, reviewId, cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return view;
    }

    public async Task<BusinessReviewView> ReportAsBusinessAsync(TenantContext tenant, Guid reviewId, string? reason, string? note, CancellationToken cancellationToken)
    {
        RequireReviews(tenant);
        var cleanReason = ReviewRules.Reason(reason);
        var cleanNote = ReviewRules.Note(note);
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        var status = await LockReviewAsync(unitOfWork, tenant.OrganizationId, reviewId, cancellationToken);
        await using (var open = unitOfWork.Command(
            "SELECT 1 FROM marketplace.review_reports WHERE organization_id = $1 AND review_id = $2 AND reported_by = 'business' AND decided_at IS NULL",
            tenant.OrganizationId,
            reviewId))
        {
            if (await open.ExecuteScalarAsync(cancellationToken) is not null)
            {
                throw AlreadyReported();
            }
        }

        if (status == "hidden_by_operator")
        {
            throw new DomainRuleViolationException(ViolationKind.Conflict, "review.already_hidden", "This review is already hidden.");
        }

        await AddReportAsync(unitOfWork, tenant.OrganizationId, reviewId, status, cleanReason, cleanNote, "business", tenant.UserAccountId, cancellationToken);
        await AuditAsync(unitOfWork, tenant, "review.reported", reviewId, new { reason = cleanReason, by = "business" }, cancellationToken);
        await DirectoryIndex.RefreshAsync(unitOfWork, tenant.OrganizationId, time.GetUtcNow(), cancellationToken);
        var view = await ReadBusinessReviewAsync(unitOfWork, tenant.OrganizationId, reviewId, cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return view;
    }

    public async Task<ReviewRequestPage> ListRequestsAsync(TenantContext tenant, Guid? before, int limit, CancellationToken cancellationToken)
    {
        RequireReviews(tenant);
        limit = Math.Clamp(limit, 1, 100);
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        var items = new List<ReviewRequestView>();
        await using (var command = unitOfWork.Command(
            $"""
            SELECT {RequestColumns} FROM marketplace.review_requests
            WHERE organization_id = $1 AND ($2::uuid IS NULL OR id < $2)
            ORDER BY id DESC
            LIMIT $3
            """,
            tenant.OrganizationId,
            before,
            limit + 1))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                items.Add(ReadRequest(reader));
            }
        }

        var sent = await SentInWindowAsync(unitOfWork, tenant.OrganizationId, cancellationToken);
        var page = items.Take(limit).ToList();
        return new ReviewRequestPage(page, items.Count > limit ? page[^1].Id : null, sent, ReviewRules.MaxRequestsPerWindow);
    }

    public async Task<CreatedReviewRequest> CreateRequestAsync(TenantContext tenant, string? phone, string? customerLabel, CancellationToken cancellationToken)
    {
        RequireReviews(tenant);
        var e164 = ReviewRules.Phone(phone);
        var label = ReviewRules.Label(customerLabel);
        var phoneHash = ReviewRules.PhoneHash(await pepper.RequireAsync(cancellationToken), tenant.OrganizationId, e164);

        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        await using (var ensure = unitOfWork.Command(
            "INSERT INTO marketplace.businesses (organization_id, created_at, updated_at) VALUES ($1, now(), now()) ON CONFLICT (organization_id) DO NOTHING",
            tenant.OrganizationId))
        {
            await ensure.ExecuteNonQueryAsync(cancellationToken);
        }

        // One request at a time per business, so the window's count cannot be raced past.
        await using (var lockRow = unitOfWork.Command("SELECT 1 FROM marketplace.businesses WHERE organization_id = $1 FOR UPDATE", tenant.OrganizationId))
        {
            await lockRow.ExecuteNonQueryAsync(cancellationToken);
        }

        if (await SentInWindowAsync(unitOfWork, tenant.OrganizationId, cancellationToken) >= ReviewRules.MaxRequestsPerWindow)
        {
            throw new DomainRuleViolationException(ViolationKind.TooManyRequests, "review_request.limit_reached", $"Up to {ReviewRules.MaxRequestsPerWindow} review requests in 30 days.");
        }

        var now = time.GetUtcNow();
        await using (var existing = unitOfWork.Command(
            """
            SELECT used_at, expires_at FROM marketplace.review_requests
            WHERE organization_id = $1 AND phone_hash = $2 AND (used_at IS NULL OR used_at > $3)
            ORDER BY id DESC LIMIT 1
            """,
            tenant.OrganizationId,
            phoneHash,
            now - ReviewRules.ReviewInterval))
        await using (var reader = await existing.ExecuteReaderAsync(cancellationToken))
        {
            if (await reader.ReadAsync(cancellationToken))
            {
                if (!reader.IsDBNull(0))
                {
                    throw new DomainRuleViolationException(ViolationKind.Conflict, "review_request.recently_reviewed", "This customer reviewed the business in the last 90 days.", "phone");
                }

                if (reader.GetFieldValue<DateTimeOffset>(1) > now)
                {
                    throw new DomainRuleViolationException(ViolationKind.Conflict, "review_request.already_open", "This customer already has an open review link.", "phone");
                }
            }
        }

        var (token, hash) = SecretToken.New(TokenBytes);
        var id = Guid.CreateVersion7();
        await using (var insert = unitOfWork.Command(
            """
            INSERT INTO marketplace.review_requests (organization_id, id, source, token_hash, phone_hash, phone_last4, customer_label, created_by, sent_at, expires_at)
            VALUES ($1, $2, 'review_request', $3, $4, $5, $6, $7, $8, $9)
            """,
            tenant.OrganizationId,
            id,
            hash,
            phoneHash,
            ReviewRules.LastFour(e164),
            label,
            tenant.UserAccountId,
            now,
            now + ReviewRules.RequestLifetime))
        {
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }

        await AuditAsync(unitOfWork, tenant, "review_request.created", id, new { source = "review_request" }, cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return new CreatedReviewRequest(
            new ReviewRequestView(id, "review_request", label, ReviewRules.LastFour(e164), now, now + ReviewRules.RequestLifetime, null),
            token);
    }

    public async Task<string?> IssueForInquiryAsync(Guid organizationId, Guid inquiryId, Guid customerAccountId, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, null, organizationId, cancellationToken);
        var token = await IssueForInquiryAsync(unitOfWork, organizationId, inquiryId, customerAccountId, time.GetUtcNow(), cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return token;
    }

    /// <summary>
    /// <see cref="IssueForInquiryAsync(Guid, Guid, Guid, CancellationToken)"/> inside the caller's transaction: as the
    /// app role in the business's tenant, or as the platform role in the Worker's daily run
    /// (<see cref="InquiryReviewRequests"/>).
    /// </summary>
    internal static async Task<string?> IssueForInquiryAsync(
        UnitOfWork unitOfWork, Guid organizationId, Guid inquiryId, Guid customerAccountId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        await LockCustomerAsync(unitOfWork, organizationId, customerAccountId, cancellationToken);
        if (await ReviewedSinceAsync(unitOfWork, organizationId, customerAccountId, now - ReviewRules.ReviewInterval, cancellationToken))
        {
            return null;
        }

        await using (var open = unitOfWork.Command(
            "SELECT 1 FROM marketplace.review_requests WHERE organization_id = $1 AND customer_account_id = $2 AND used_at IS NULL AND expires_at > $3",
            organizationId,
            customerAccountId,
            now))
        {
            if (await open.ExecuteScalarAsync(cancellationToken) is not null)
            {
                return null;
            }
        }

        var (token, hash) = SecretToken.New(TokenBytes);
        var id = Guid.CreateVersion7();
        await using (var insert = unitOfWork.Command(
            """
            INSERT INTO marketplace.review_requests (organization_id, id, source, token_hash, customer_account_id, inquiry_id, sent_at, expires_at)
            VALUES ($1, $2, 'inquiry', $3, $4, $5, $6, $7)
            """,
            organizationId,
            id,
            hash,
            customerAccountId,
            inquiryId,
            now,
            now + ReviewRules.RequestLifetime))
        {
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }

        await AuditWriter.WriteAsync(unitOfWork, new AuditEvent(organizationId, "system", null, "review_request.created", "review_request", id, $"inquiry:{inquiryId:N}", new { source = "inquiry" }), cancellationToken);
        return token;
    }

    internal static async Task<RatingView> RatingAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            "SELECT review_count, score_overall, score_quality, score_price, score_time, score_attitude FROM marketplace.business_ratings WHERE organization_id = $1",
            organizationId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        return await reader.ReadAsync(cancellationToken)
            ? new RatingView(reader.GetInt32(0), reader.GetDecimal(1), reader.GetDecimal(2), reader.GetDecimal(3), reader.GetDecimal(4), reader.GetDecimal(5))
            : RatingView.None;
    }

    private static async Task AddReportAsync(
        UnitOfWork unitOfWork, Guid organizationId, Guid reviewId, string status, string reason, string? note, string reportedBy, Guid reporter, CancellationToken cancellationToken)
    {
        await using (var insert = unitOfWork.Command(
            """
            INSERT INTO marketplace.review_reports (organization_id, id, review_id, reason, note, reported_by, reporter_account_id, created_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, now())
            """,
            organizationId,
            Guid.CreateVersion7(),
            reviewId,
            reason,
            note,
            reportedBy,
            reporter))
        {
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }

        // docs/55 section 6: the review stays visible while the operator decides, unless it may hold personal data.
        if (reason == ReportReasons.PersonalData && status == "published")
        {
            await using var hold = unitOfWork.Command(
                "UPDATE marketplace.reviews SET status = 'held', updated_at = now() WHERE organization_id = $1 AND id = $2",
                organizationId,
                reviewId);
            await hold.ExecuteNonQueryAsync(cancellationToken);
        }
    }

    private static async Task<string> LockReviewAsync(UnitOfWork unitOfWork, Guid organizationId, Guid reviewId, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            "SELECT status FROM marketplace.reviews WHERE organization_id = $1 AND id = $2 FOR UPDATE",
            organizationId,
            reviewId);
        return await command.ExecuteScalarAsync(cancellationToken) as string ?? throw ReviewNotFound();
    }

    private static async Task LockCustomerAsync(UnitOfWork unitOfWork, Guid organizationId, Guid accountId, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command("SELECT pg_advisory_xact_lock(hashtextextended($1, 108))", $"review:{organizationId:N}:{accountId:N}");
        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    private static async Task<bool> ReviewedSinceAsync(UnitOfWork unitOfWork, Guid organizationId, Guid accountId, DateTimeOffset since, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            "SELECT 1 FROM marketplace.reviews WHERE organization_id = $1 AND customer_account_id = $2 AND created_at > $3 LIMIT 1",
            organizationId,
            accountId,
            since);
        return await command.ExecuteScalarAsync(cancellationToken) is not null;
    }

    private async Task<int> SentInWindowAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            "SELECT count(*)::int FROM marketplace.review_requests WHERE organization_id = $1 AND source = 'review_request' AND sent_at > $2",
            organizationId,
            time.GetUtcNow() - ReviewRules.RequestWindow);
        return (int)(await command.ExecuteScalarAsync(cancellationToken))!;
    }

    private static async Task<BusinessReviewView> ReadBusinessReviewAsync(UnitOfWork unitOfWork, Guid organizationId, Guid reviewId, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            $"SELECT {BusinessReviewColumns} FROM marketplace.reviews r WHERE r.organization_id = $1 AND r.id = $2",
            organizationId,
            reviewId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        return await reader.ReadAsync(cancellationToken) ? ReadBusinessReview(reader) : throw ReviewNotFound();
    }

    private static BusinessReviewView ReadBusinessReview(NpgsqlDataReader reader) =>
        new(
            reader.GetGuid(0),
            reader.IsDBNull(1) ? null : reader.GetString(1),
            reader.GetString(2),
            new ReviewScores(reader.GetInt16(3), reader.GetInt16(4), reader.GetInt16(5), reader.GetInt16(6)),
            reader.IsDBNull(7) ? null : reader.GetString(7),
            reader.GetString(8),
            reader.GetFieldValue<DateTimeOffset>(9),
            reader.IsDBNull(10) ? null : reader.GetString(10),
            reader.IsDBNull(11) ? null : reader.GetFieldValue<DateTimeOffset>(11),
            reader.GetInt32(12),
            reader.GetBoolean(13));

    private static ReviewRequestView ReadRequest(NpgsqlDataReader reader) =>
        new(
            reader.GetGuid(0),
            reader.GetString(1),
            reader.IsDBNull(2) ? null : reader.GetString(2),
            reader.IsDBNull(3) ? null : reader.GetString(3),
            reader.GetFieldValue<DateTimeOffset>(4),
            reader.GetFieldValue<DateTimeOffset>(5),
            reader.IsDBNull(6) ? null : reader.GetFieldValue<DateTimeOffset>(6));

    /// <summary>The account's own phone when phone sign-in verified it; null otherwise.</summary>
    private static DomainRuleViolationException PhoneMismatch() =>
        new(ViolationKind.Forbidden, "review_request.phone_mismatch", "This link was sent to another phone number.", "phone");

    /// <summary>The account that signs in with this phone (verified by a code), or null; the same answer as a wrong phone.</summary>
    private static async Task<Guid?> PhoneOwnerAsync(UnitOfWork unitOfWork, string e164, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command("SELECT id FROM identity.find_account_by_phone($1)", e164);
        return await command.ExecuteScalarAsync(cancellationToken) as Guid?;
    }

    private static async Task<string?> VerifiedPhoneAsync(UnitOfWork unitOfWork, Guid accountId, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            "SELECT phone_e164 FROM identity.user_accounts WHERE id = $1 AND phone_verified_at IS NOT NULL",
            accountId);
        return await command.ExecuteScalarAsync(cancellationToken) as string;
    }

    /// <summary>The link behind a token, read as the platform role: its business and state, never the phone hash.</summary>
    private static async Task<Link> FindLinkAsync(UnitOfWork unitOfWork, string? token, CancellationToken cancellationToken)
    {
        if (token is null || token.Length is < 20 or > 100)
        {
            throw NotFound();
        }

        await using var command = unitOfWork.Command(
            """
            SELECT q.organization_id, q.id, q.source, q.expires_at, q.used_at, o.slug, o.display_name
            FROM marketplace.review_requests q
            JOIN organizations.organizations o ON o.id = q.organization_id
            WHERE q.token_hash = $1 AND o.status = 'active'
            """,
            SecretToken.Hash(token));
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
        {
            throw NotFound();
        }

        return new Link(
            reader.GetGuid(0),
            reader.GetGuid(1),
            reader.GetString(2),
            reader.GetFieldValue<DateTimeOffset>(3),
            reader.IsDBNull(4) ? null : reader.GetFieldValue<DateTimeOffset>(4),
            reader.GetString(5),
            reader.GetString(6));
    }

    private void RequireOpen(DateTimeOffset? usedAt, DateTimeOffset expiresAt)
    {
        if (usedAt is not null)
        {
            throw new DomainRuleViolationException(ViolationKind.Gone, "review_request.used", "A review was already written with this link.");
        }

        if (expiresAt <= time.GetUtcNow())
        {
            throw new DomainRuleViolationException(ViolationKind.Gone, "review_request.expired", "This review link has expired.");
        }
    }

    private static void RequireReviews(TenantContext tenant)
    {
        if (!tenant.Has(Permissions.MarketplaceReviewsReply))
        {
            throw new DomainRuleViolationException(ViolationKind.Forbidden, "permission.denied", "Only the owner manages the business's reviews.");
        }
    }

    private static DomainRuleViolationException NotFound() =>
        new(ViolationKind.NotFound, "review_request.not_found", "This review link is not valid.");

    private static DomainRuleViolationException ReviewNotFound() =>
        new(ViolationKind.NotFound, "review.not_found", "Review not found.");

    private static DomainRuleViolationException AlreadyReported() =>
        new(ViolationKind.Conflict, "review.already_reported", "You already reported this review; an operator is looking at it.");

    private static Task AuditAsync(UnitOfWork unitOfWork, TenantContext tenant, string action, Guid targetId, object? data, CancellationToken cancellationToken) =>
        AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(tenant.OrganizationId, "user", tenant.UserAccountId, action, action.StartsWith("review_request", StringComparison.Ordinal) ? "review_request" : "review", targetId, tenant.CorrelationId, data),
            cancellationToken);

    private Task<UnitOfWork> BeginAsync(TenantContext tenant, CancellationToken cancellationToken) =>
        UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, tenant.UserAccountId, tenant.OrganizationId, cancellationToken);

    private sealed record Link(Guid OrganizationId, Guid RequestId, string Source, DateTimeOffset ExpiresAt, DateTimeOffset? UsedAt, string Slug, string BusinessName);
}
