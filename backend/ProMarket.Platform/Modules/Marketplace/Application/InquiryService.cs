using Npgsql;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Security;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Marketplace.Domain;
using ProMarket.Platform.Modules.Notifications.Application;

namespace ProMarket.Platform.Modules.Marketplace.Application;

/// <summary>
/// What a customer sends from `/p/&lt;slug&gt;/contact`. <see cref="WhatsAppOptIn"/>: the form's "tell me on WhatsApp"
/// box (docs/56 section 2.1); recorded as the account's WhatsApp consent when the account has a verified phone,
/// ignored otherwise (the inquiry never fails for it).
/// </summary>
public sealed record InquiryDraft(
    string? BusinessSlug,
    Guid? TradeId,
    Guid? CityId,
    string? Description,
    string? Urgency,
    string? PreferredTime,
    string? Neighbourhood,
    bool WhatsAppOptIn = false);

/// <summary>The other side of a conversation as the customer sees it: the business's public name and page.</summary>
public sealed record InquiryBusinessView(string Slug, string DisplayName);

/// <summary>The customer as the business sees them after the inquiry (rule R-6). Phone comes with phone sign-in (M-6).</summary>
public sealed record InquiryCustomerView(string DisplayName, string? Email, string? Phone);

/// <summary>A message; <see cref="OrganizationId"/> is set on a message just written, for its photo's link.</summary>
public sealed record InquiryMessageView(Guid Id, string Author, string? Body, Guid? MediaId, DateTimeOffset CreatedAt, Guid? OrganizationId = null);

/// <summary>One row of an inbox: <see cref="Unread"/> counts the other side's messages the reader has not seen.</summary>
public sealed record InquirySummaryView(
    Guid Id,
    Guid OrganizationId,
    string Status,
    string Urgency,
    TradeView Trade,
    CityView City,
    string Preview,
    string LastAuthor,
    DateTimeOffset LastMessageAt,
    DateTimeOffset CreatedAt,
    int Unread,
    InquiryBusinessView? Business,
    string? CustomerName);

public sealed record InquiryListView(IReadOnlyList<InquirySummaryView> Items, int UnreadConversations, int NewCount);

/// <summary>
/// A whole conversation. <see cref="OtherSideReadAt"/> is the read receipt: every message of the reader's side written
/// up to it was seen. Exactly one of <see cref="Business"/> (customer view) and <see cref="Customer"/> (business view).
/// <see cref="ReviewAvailable"/> (customer view only): an open review link for this inquiry waits (docs/55 section 3.1).
/// </summary>
public sealed record InquiryDetailView(
    Guid Id,
    Guid OrganizationId,
    string Status,
    string Urgency,
    string? PreferredTime,
    string? Neighbourhood,
    TradeView Trade,
    CityView City,
    string Description,
    DateTimeOffset CreatedAt,
    DateTimeOffset? FirstReplyAt,
    DateTimeOffset? OtherSideReadAt,
    IReadOnlyList<InquiryMessageView> Messages,
    InquiryBusinessView? Business,
    InquiryCustomerView? Customer,
    bool ReviewAvailable = false);

/// <summary>
/// Inquiries and the chat between a customer and the one business they chose (docs/56 section 1, docs/51 journey 2.1
/// and rules R-6 and R-7, P-2: no routing). The customer side is keyed by the caller's account and reads across
/// businesses through row-level security on `customer_account_id`; every write runs inside the business's tenant, as
/// the customer's account. The business side is a tenant route with `inquiries.manage`.
/// </summary>
public interface IInquiryService
{
    Task<InquiryDetailView> CreateAsync(AccountSnapshot customer, string correlationId, InquiryDraft draft, CancellationToken cancellationToken);

    Task<InquiryListView> ListMineAsync(AccountSnapshot customer, CancellationToken cancellationToken);

    Task<InquiryDetailView> GetMineAsync(AccountSnapshot customer, Guid inquiryId, CancellationToken cancellationToken);

    /// <summary>
    /// Sends text, photos (finished uploads of this customer for this inquiry, <see cref="IInquiryPhotoService"/>) or
    /// both: one message per photo, in order, the text on the last. Returns the last message written.
    /// </summary>
    Task<InquiryMessageView> SendAsCustomerAsync(AccountSnapshot customer, Guid inquiryId, string? body, CancellationToken cancellationToken, IReadOnlyList<Guid>? mediaIds = null);

    Task MarkReadAsCustomerAsync(AccountSnapshot customer, Guid inquiryId, CancellationToken cancellationToken);

    Task<InquiryDetailView> CloseAsCustomerAsync(AccountSnapshot customer, string correlationId, Guid inquiryId, CancellationToken cancellationToken);

    /// <summary>
    /// The review link of the caller's inquiry (docs/55 section 3.1), issued by the daily run: a fresh single-use token
    /// for `/r#&lt;token&gt;`, replacing the one before. The link works only for this account, so handing out a new token
    /// leaks nothing. 404 `review_request.not_found` when no open link waits.
    /// </summary>
    Task<string> OpenReviewLinkAsync(AccountSnapshot customer, Guid inquiryId, CancellationToken cancellationToken);

    Task<InquiryListView> ListForBusinessAsync(TenantContext tenant, string? status, CancellationToken cancellationToken);

    Task<InquiryDetailView> GetForBusinessAsync(TenantContext tenant, Guid inquiryId, CancellationToken cancellationToken);

    /// <summary>As <see cref="SendAsCustomerAsync"/>, for the business; any message also lifts rule R-7's pause.</summary>
    Task<InquiryMessageView> SendAsBusinessAsync(TenantContext tenant, Guid inquiryId, string? body, CancellationToken cancellationToken, IReadOnlyList<Guid>? mediaIds = null);

    Task MarkReadAsBusinessAsync(TenantContext tenant, Guid inquiryId, CancellationToken cancellationToken);

    Task<InquiryDetailView> SetStatusAsync(TenantContext tenant, Guid inquiryId, string? status, CancellationToken cancellationToken);
}

/// <summary>
/// What other modules may ask about inquiries without reading them. Reviews (task M-8, rule R-4) accept a review from a
/// customer who sent the business an inquiry.
/// </summary>
public interface IInquiryFacts
{
    /// <summary>True when <paramref name="customerAccountId"/> sent the business at least one inquiry.</summary>
    Task<bool> HasInquiredAsync(Guid organizationId, Guid customerAccountId, CancellationToken cancellationToken);

    /// <summary>The customer's latest inquiry to the business, or null; for tying a review to the conversation.</summary>
    Task<Guid?> LatestInquiryAsync(Guid organizationId, Guid customerAccountId, CancellationToken cancellationToken);
}

public sealed class InquiryService(IDataSourceProvider dataSources, IPublicBusinessPages businesses, InquiryPhotoLimits? photoLimits = null, TimeProvider? clock = null) : IInquiryService, IInquiryFacts
{
    private readonly InquiryPhotoLimits limits = photoLimits ?? InquiryPhotoLimits.Default;
    private readonly TimeProvider time = clock ?? TimeProvider.System;

    private const int ListLimit = 100;
    private const int MessageLimit = 500;

    /// <summary>The columns of a list row, for a reader whose side is $2 ('customer' or 'business').</summary>
    private const string SummaryColumns =
        """
        i.id, i.organization_id, i.status, i.urgency, t.id, t.slug, t.name_he, t.licensed, c.id, c.slug, c.name_he, c.area_slug,
        lm.body, lm.author, i.last_message_at, i.created_at,
        (SELECT count(*) FROM marketplace.inquiry_messages m
         WHERE m.organization_id = i.organization_id AND m.inquiry_id = i.id AND m.author <> $2
           AND m.created_at > coalesce(CASE WHEN $2 = 'customer' THEN i.customer_read_at ELSE i.business_read_at END, '-infinity'))::int
        """;

    private const string SummaryJoins =
        """
        JOIN marketplace.trades t ON t.id = i.trade_id
        JOIN marketplace.cities c ON c.id = i.city_id
        LEFT JOIN LATERAL (
            SELECT m.body, m.author FROM marketplace.inquiry_messages m
            WHERE m.organization_id = i.organization_id AND m.inquiry_id = i.id
            ORDER BY m.created_at DESC, m.id DESC LIMIT 1) lm ON true
        """;

    // ---- customer side ----------------------------------------------------------------------------------------------

    public async Task<InquiryDetailView> CreateAsync(AccountSnapshot customer, string correlationId, InquiryDraft draft, CancellationToken cancellationToken)
    {
        var clean = InquiryRules.Inquiry(draft.TradeId, draft.CityId, draft.Description, draft.Urgency, draft.PreferredTime, draft.Neighbourhood);
        var page = draft.BusinessSlug is { } slug ? await businesses.FindAsync(slug, cancellationToken) : null;
        if (page is null)
        {
            throw new DomainRuleViolationException(ViolationKind.NotFound, "business.not_found", "There is no such business page.");
        }

        if (page.Trades.All(t => t.Id != clean.TradeId))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "inquiry.trade_not_offered", "This business does not offer this trade.", "tradeId");
        }

        if (page.Cities.All(c => c.Id != clean.CityId))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "inquiry.city_not_served", "This business does not serve this city.", "cityId");
        }

        var organizationId = page.OrganizationId;
        var me = customer.UserAccountId;
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, me, organizationId, cancellationToken);

        // One customer's inquiries are counted one at a time, so two sends at once can't both pass the limits.
        await using (var serialize = unitOfWork.Command("SELECT pg_advisory_xact_lock(hashtextextended('inquiry:' || $1::text, 0))", me))
        {
            await serialize.ExecuteNonQueryAsync(cancellationToken);
        }

        await using (var own = unitOfWork.Command(
            "SELECT 1 FROM organizations.memberships WHERE organization_id = $1 AND user_account_id = $2 AND status <> 'removed' AND role <> 'client'",
            organizationId,
            me))
        {
            if (await own.ExecuteScalarAsync(cancellationToken) is not null)
            {
                throw new DomainRuleViolationException(ViolationKind.Validation, "inquiry.own_business", "You can't send an inquiry to your own business.");
            }
        }

        await CheckLimitsAsync(unitOfWork, me, organizationId, cancellationToken);
        var personId = await EnsureCustomerPersonAsync(unitOfWork, organizationId, me, cancellationToken);

        var id = Guid.CreateVersion7();
        await using (var insert = unitOfWork.Command(
            """
            INSERT INTO marketplace.inquiries (organization_id, id, customer_account_id, customer_person_id, trade_id, city_id, description,
                urgency, preferred_time, neighbourhood, status, last_message_at, customer_read_at, created_at, updated_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'new', now(), now(), now(), now())
            """,
            organizationId, id, me, personId, clean.TradeId, clean.CityId, clean.Description, clean.Urgency, clean.PreferredTime, clean.Neighbourhood))
        {
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }

        // The description opens the chat, so both sides read one thread from its first line.
        await InsertMessageAsync(unitOfWork, organizationId, id, "customer", me, clean.Description, cancellationToken);
        await NotifyStaffAsync(unitOfWork, organizationId, id, "inquiry.new", cancellationToken);
        if (draft.WhatsAppOptIn)
        {
            await WhatsAppConsents.GrantAsync(unitOfWork, me, "contact_form", DateTimeOffset.UtcNow, cancellationToken);
        }

        await AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(organizationId, "user", me, "inquiry.created", "inquiry", id, correlationId, new { tradeId = clean.TradeId, cityId = clean.CityId, urgency = clean.Urgency }),
            cancellationToken);
        var detail = await ReadDetailAsync(unitOfWork, organizationId, id, "customer", cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return detail with { Business = new InquiryBusinessView(page.Slug, page.DisplayName) };
    }

    public async Task<InquiryListView> ListMineAsync(AccountSnapshot customer, CancellationToken cancellationToken)
    {
        var items = new List<InquirySummaryView>();
        await using (var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, customer.UserAccountId, null, cancellationToken))
        await using (var command = unitOfWork.Command(
            $"""
            SELECT {SummaryColumns}
            FROM marketplace.inquiries i
            {SummaryJoins}
            WHERE i.customer_account_id = $1
            ORDER BY i.last_message_at DESC, i.id DESC
            LIMIT {ListLimit}
            """,
            customer.UserAccountId,
            "customer"))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                items.Add(ReadSummary(reader, null));
            }
        }

        var names = await BusinessNamesAsync(items.Select(i => i.OrganizationId).Distinct().ToArray(), cancellationToken);
        var withNames = items
            .Select(i => i with { Business = names.TryGetValue(i.OrganizationId, out var b) ? b : new InquiryBusinessView("", "עסק שאינו פעיל") })
            .ToList();
        return new InquiryListView(withNames, withNames.Count(i => i.Unread > 0), 0);
    }

    public async Task<InquiryDetailView> GetMineAsync(AccountSnapshot customer, Guid inquiryId, CancellationToken cancellationToken)
    {
        var organizationId = await OrganizationOfMineAsync(customer, inquiryId, cancellationToken);
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, customer.UserAccountId, organizationId, cancellationToken);
        var detail = await ReadDetailAsync(unitOfWork, organizationId, inquiryId, "customer", cancellationToken);
        var names = await BusinessNamesAsync([organizationId], cancellationToken);
        return detail with { Business = names.GetValueOrDefault(organizationId) ?? new InquiryBusinessView("", "עסק שאינו פעיל") };
    }

    public async Task<InquiryMessageView> SendAsCustomerAsync(AccountSnapshot customer, Guid inquiryId, string? body, CancellationToken cancellationToken, IReadOnlyList<Guid>? mediaIds = null)
    {
        var clean = InquiryRules.Message(body, mediaIds, limits.PerMessage);
        var organizationId = await OrganizationOfMineAsync(customer, inquiryId, cancellationToken);
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, customer.UserAccountId, organizationId, cancellationToken);
        var state = await LockAsync(unitOfWork, organizationId, inquiryId, customer.UserAccountId, cancellationToken);
        if (!InquiryRules.AcceptsMessages(state.Status))
        {
            throw Closed();
        }

        // The staff hear about the first message they have not read yet, not about every line of a burst.
        var firstUnread = state.BusinessReadAt is not null && !await HasUnreadAsync(unitOfWork, organizationId, inquiryId, "customer", state.BusinessReadAt, cancellationToken);
        var message = await WriteMessagesAsync(unitOfWork, organizationId, inquiryId, "customer", customer.UserAccountId, customer.UserAccountId, clean, cancellationToken);
        await using (var touch = unitOfWork.Command(
            "UPDATE marketplace.inquiries SET last_message_at = $3, customer_read_at = $3, updated_at = now() WHERE organization_id = $1 AND id = $2",
            organizationId, inquiryId, message.CreatedAt))
        {
            await touch.ExecuteNonQueryAsync(cancellationToken);
        }

        if (firstUnread)
        {
            await NotifyStaffAsync(unitOfWork, organizationId, inquiryId, "inquiry.message", cancellationToken);
        }

        await unitOfWork.CommitAsync(cancellationToken);
        return message;
    }

    public async Task MarkReadAsCustomerAsync(AccountSnapshot customer, Guid inquiryId, CancellationToken cancellationToken)
    {
        var organizationId = await OrganizationOfMineAsync(customer, inquiryId, cancellationToken);
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, customer.UserAccountId, organizationId, cancellationToken);
        await using (var update = unitOfWork.Command(
            "UPDATE marketplace.inquiries SET customer_read_at = greatest(customer_read_at, now()) WHERE organization_id = $1 AND id = $2 AND customer_account_id = $3",
            organizationId, inquiryId, customer.UserAccountId))
        {
            await update.ExecuteNonQueryAsync(cancellationToken);
        }

        await unitOfWork.CommitAsync(cancellationToken);
    }

    public async Task<InquiryDetailView> CloseAsCustomerAsync(AccountSnapshot customer, string correlationId, Guid inquiryId, CancellationToken cancellationToken)
    {
        var organizationId = await OrganizationOfMineAsync(customer, inquiryId, cancellationToken);
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, customer.UserAccountId, organizationId, cancellationToken);
        var state = await LockAsync(unitOfWork, organizationId, inquiryId, customer.UserAccountId, cancellationToken);
        if (state.Status != "closed")
        {
            await ChangeStatusAsync(unitOfWork, organizationId, inquiryId, "closed", cancellationToken);
            await AuditWriter.WriteAsync(
                unitOfWork,
                new AuditEvent(organizationId, "user", customer.UserAccountId, "inquiry.status.changed", "inquiry", inquiryId, correlationId, new { from = state.Status, to = "closed", by = "customer" }),
                cancellationToken);
        }

        var detail = await ReadDetailAsync(unitOfWork, organizationId, inquiryId, "customer", cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        var names = await BusinessNamesAsync([organizationId], cancellationToken);
        return detail with { Business = names.GetValueOrDefault(organizationId) ?? new InquiryBusinessView("", "עסק שאינו פעיל") };
    }

    public async Task<string> OpenReviewLinkAsync(AccountSnapshot customer, Guid inquiryId, CancellationToken cancellationToken)
    {
        var organizationId = await OrganizationOfMineAsync(customer, inquiryId, cancellationToken);
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, customer.UserAccountId, organizationId, cancellationToken);
        var (token, hash) = SecretToken.New(ReviewService.TokenBytes);
        await using (var update = unitOfWork.Command(
            """
            UPDATE marketplace.review_requests SET token_hash = $4
            WHERE organization_id = $1 AND inquiry_id = $2 AND customer_account_id = $3 AND source = 'inquiry'
              AND used_at IS NULL AND expires_at > now()
            """,
            organizationId, inquiryId, customer.UserAccountId, hash))
        {
            if (await update.ExecuteNonQueryAsync(cancellationToken) == 0)
            {
                throw new DomainRuleViolationException(ViolationKind.NotFound, "review_request.not_found", "There is no review link for this inquiry.");
            }
        }

        await unitOfWork.CommitAsync(cancellationToken);
        return token;
    }

    // ---- business side ----------------------------------------------------------------------------------------------

    public async Task<InquiryListView> ListForBusinessAsync(TenantContext tenant, string? status, CancellationToken cancellationToken)
    {
        RequireManager(tenant);
        if (status is not null && !InquiryRules.Statuses.Contains(status))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "inquiry.status_invalid", "Choose one of the statuses.", "status");
        }

        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        var items = new List<InquirySummaryView>();
        await using (var command = unitOfWork.Command(
            $"""
            SELECT {SummaryColumns}, p.display_name
            FROM marketplace.inquiries i
            {SummaryJoins}
            JOIN people.people p ON p.organization_id = i.organization_id AND p.id = i.customer_person_id
            WHERE i.organization_id = $1 AND ($3::text IS NULL OR i.status = $3)
            ORDER BY i.last_message_at DESC, i.id DESC
            LIMIT {ListLimit}
            """,
            tenant.OrganizationId,
            "business",
            status))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                items.Add(ReadSummary(reader, reader.GetString(17)));
            }
        }

        var (unread, fresh) = await BusinessCountsAsync(unitOfWork, tenant.OrganizationId, cancellationToken);
        return new InquiryListView(items, unread, fresh);
    }

    public async Task<InquiryDetailView> GetForBusinessAsync(TenantContext tenant, Guid inquiryId, CancellationToken cancellationToken)
    {
        RequireManager(tenant);
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        return await ReadDetailAsync(unitOfWork, tenant.OrganizationId, inquiryId, "business", cancellationToken);
    }

    public async Task<InquiryMessageView> SendAsBusinessAsync(TenantContext tenant, Guid inquiryId, string? body, CancellationToken cancellationToken, IReadOnlyList<Guid>? mediaIds = null)
    {
        RequireManager(tenant);
        var clean = InquiryRules.Message(body, mediaIds, limits.PerMessage);
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        var state = await LockAsync(unitOfWork, tenant.OrganizationId, inquiryId, null, cancellationToken);
        if (!InquiryRules.AcceptsMessages(state.Status))
        {
            throw Closed();
        }

        var firstUnread = !await HasUnreadAsync(unitOfWork, tenant.OrganizationId, inquiryId, "business", state.CustomerReadAt, cancellationToken);
        var message = await WriteMessagesAsync(unitOfWork, tenant.OrganizationId, inquiryId, "business", tenant.UserAccountId, tenant.MembershipId, clean, cancellationToken);

        // The first answer moves a new inquiry to "contacted" and starts the reply-time clock (R-7).
        await using (var touch = unitOfWork.Command(
            """
            UPDATE marketplace.inquiries
            SET last_message_at = $3, business_read_at = $3, updated_at = now(),
                first_reply_at = coalesce(first_reply_at, $3),
                status = CASE WHEN status = 'new' THEN 'contacted' ELSE status END
            WHERE organization_id = $1 AND id = $2
            """,
            tenant.OrganizationId, inquiryId, message.CreatedAt))
        {
            await touch.ExecuteNonQueryAsync(cancellationToken);
        }

        if (firstUnread && state.CustomerPersonId is { } person)
        {
            await NotificationRequests.WriteAsync(
                unitOfWork,
                new NotificationRequest(tenant.OrganizationId, person, "inquiry.reply", "inquiry", inquiryId, new Dictionary<string, Guid> { ["inquiryId"] = inquiryId }),
                cancellationToken);
        }

        // Rule R-7: answering lifts a pause for unanswered inquiries (and stores R-1 and the directory row again).
        var resumed = await UnansweredInquiries.ResumeAsync(unitOfWork, tenant.OrganizationId, tenant.UserAccountId, tenant.CorrelationId, "reply", time.GetUtcNow(), cancellationToken);

        // The first answer changes the median reply time, which the directory shows and ranks by (docs/54 section 4).
        if (!state.Replied && !resumed)
        {
            await DirectoryIndex.RefreshAsync(unitOfWork, tenant.OrganizationId, message.CreatedAt, cancellationToken);
        }

        await unitOfWork.CommitAsync(cancellationToken);
        return message;
    }

    public async Task MarkReadAsBusinessAsync(TenantContext tenant, Guid inquiryId, CancellationToken cancellationToken)
    {
        RequireManager(tenant);
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        int changed;
        await using (var update = unitOfWork.Command(
            "UPDATE marketplace.inquiries SET business_read_at = greatest(coalesce(business_read_at, '-infinity'), now()) WHERE organization_id = $1 AND id = $2",
            tenant.OrganizationId, inquiryId))
        {
            changed = await update.ExecuteNonQueryAsync(cancellationToken);
        }

        if (changed == 0)
        {
            throw NotFound();
        }

        await unitOfWork.CommitAsync(cancellationToken);
    }

    public async Task<InquiryDetailView> SetStatusAsync(TenantContext tenant, Guid inquiryId, string? status, CancellationToken cancellationToken)
    {
        RequireManager(tenant);
        var wanted = InquiryRules.BusinessStatus(status);
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        var state = await LockAsync(unitOfWork, tenant.OrganizationId, inquiryId, null, cancellationToken);
        if (state.Status != wanted)
        {
            await ChangeStatusAsync(unitOfWork, tenant.OrganizationId, inquiryId, wanted, cancellationToken);
            await AuditWriter.WriteAsync(
                unitOfWork,
                new AuditEvent(tenant.OrganizationId, "user", tenant.UserAccountId, "inquiry.status.changed", "inquiry", inquiryId, tenant.CorrelationId, new { from = state.Status, to = wanted, by = "business" }),
                cancellationToken);
        }

        var detail = await ReadDetailAsync(unitOfWork, tenant.OrganizationId, inquiryId, "business", cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return detail;
    }

    // ---- facts for other modules ------------------------------------------------------------------------------------

    public async Task<bool> HasInquiredAsync(Guid organizationId, Guid customerAccountId, CancellationToken cancellationToken) =>
        await LatestInquiryAsync(organizationId, customerAccountId, cancellationToken) is not null;

    public async Task<Guid?> LatestInquiryAsync(Guid organizationId, Guid customerAccountId, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, null, organizationId, cancellationToken);
        await using var command = unitOfWork.Command(
            "SELECT id FROM marketplace.inquiries WHERE organization_id = $1 AND customer_account_id = $2 ORDER BY created_at DESC LIMIT 1",
            organizationId,
            customerAccountId);
        return await command.ExecuteScalarAsync(cancellationToken) as Guid?;
    }

    // ---- shared -----------------------------------------------------------------------------------------------------

    private sealed record LockedInquiry(string Status, Guid? CustomerPersonId, DateTimeOffset CustomerReadAt, DateTimeOffset? BusinessReadAt, bool Replied);

    /// <summary>The inquiry's row, locked; for the customer only their own (<paramref name="customerAccountId"/>).</summary>
    private static async Task<LockedInquiry> LockAsync(UnitOfWork unitOfWork, Guid organizationId, Guid inquiryId, Guid? customerAccountId, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            """
            SELECT status, customer_person_id, customer_read_at, business_read_at, first_reply_at IS NOT NULL FROM marketplace.inquiries
            WHERE organization_id = $1 AND id = $2 AND ($3::uuid IS NULL OR customer_account_id = $3)
            FOR UPDATE
            """,
            organizationId, inquiryId, customerAccountId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
        {
            throw NotFound();
        }

        return new LockedInquiry(
            reader.GetString(0),
            reader.GetGuid(1),
            await reader.GetFieldValueAsync<DateTimeOffset>(2, cancellationToken),
            await reader.IsDBNullAsync(3, cancellationToken) ? null : await reader.GetFieldValueAsync<DateTimeOffset>(3, cancellationToken),
            reader.GetBoolean(4));
    }

    private static async Task ChangeStatusAsync(UnitOfWork unitOfWork, Guid organizationId, Guid inquiryId, string status, CancellationToken cancellationToken)
    {
        await using var update = unitOfWork.Command(
            """
            UPDATE marketplace.inquiries
            SET status = $3, updated_at = now(),
                done_at = CASE WHEN $3 = 'won' THEN coalesce(done_at, now()) ELSE done_at END,
                closed_at = CASE WHEN $3 = 'closed' THEN now() ELSE NULL END
            WHERE organization_id = $1 AND id = $2
            """,
            organizationId, inquiryId, status);
        await update.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <summary>Whether the <paramref name="author"/> side already has a message the other side has not read since <paramref name="readAt"/>.</summary>
    private static async Task<bool> HasUnreadAsync(UnitOfWork unitOfWork, Guid organizationId, Guid inquiryId, string author, DateTimeOffset? readAt, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            "SELECT 1 FROM marketplace.inquiry_messages WHERE organization_id = $1 AND inquiry_id = $2 AND author = $3 AND created_at > coalesce($4, '-infinity'::timestamptz) LIMIT 1",
            organizationId, inquiryId, author, readAt);
        return await command.ExecuteScalarAsync(cancellationToken) is not null;
    }

    private static async Task<InquiryMessageView> InsertMessageAsync(
        UnitOfWork unitOfWork, Guid organizationId, Guid inquiryId, string author, Guid accountId, string? body, CancellationToken cancellationToken, Guid? mediaId = null)
    {
        var id = Guid.CreateVersion7();
        await using var insert = unitOfWork.Command(
            """
            INSERT INTO marketplace.inquiry_messages (organization_id, inquiry_id, id, author, author_account_id, body, media_id, created_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, clock_timestamp())
            RETURNING created_at
            """,
            organizationId, inquiryId, id, author, accountId, body, mediaId);
        var createdAt = (DateTime)(await insert.ExecuteScalarAsync(cancellationToken))!;
        return new InquiryMessageView(id, author, body, mediaId, new DateTimeOffset(DateTime.SpecifyKind(createdAt, DateTimeKind.Utc)), organizationId);
    }

    /// <summary>
    /// One send (task INQ-2): each photo its own message, in order, the text on the last one; returns the last. A photo
    /// must be a finished upload (`ready`) of this inquiry by this uploader (<paramref name="createdBy"/>: the customer's
    /// account, or the member's membership) that no message carries yet; otherwise 400 `message.photo_invalid`.
    /// </summary>
    private static async Task<InquiryMessageView> WriteMessagesAsync(
        UnitOfWork unitOfWork, Guid organizationId, Guid inquiryId, string author, Guid accountId, Guid createdBy, CleanMessage clean, CancellationToken cancellationToken)
    {
        if (clean.MediaIds.Count == 0)
        {
            return await InsertMessageAsync(unitOfWork, organizationId, inquiryId, author, accountId, clean.Body, cancellationToken);
        }

        await using (var check = unitOfWork.Command(
            """
            SELECT count(*) FROM (
                SELECT o.id FROM media.media_objects o
                WHERE o.organization_id = $1 AND o.id = ANY($2) AND o.purpose = 'inquiry_photo' AND o.owner_id = $3
                  AND o.created_by = $4 AND o.status = 'ready'
                  AND NOT EXISTS (SELECT 1 FROM marketplace.inquiry_messages m WHERE m.organization_id = o.organization_id AND m.media_id = o.id)
                FOR UPDATE OF o) found
            """,
            organizationId, clean.MediaIds.ToArray(), inquiryId, createdBy))
        {
            if ((long)(await check.ExecuteScalarAsync(cancellationToken))! != clean.MediaIds.Count)
            {
                throw new DomainRuleViolationException(ViolationKind.Validation, "message.photo_invalid", "A photo is not ready, not yours or already sent.", "mediaIds");
            }
        }

        InquiryMessageView? last = null;
        for (var i = 0; i < clean.MediaIds.Count; i++)
        {
            var body = i == clean.MediaIds.Count - 1 ? clean.Body : null;
            last = await InsertMessageAsync(unitOfWork, organizationId, inquiryId, author, accountId, body, cancellationToken, clean.MediaIds[i]);
        }

        return last!;
    }

    /// <summary>docs/56 section 1: 5 a day per customer and 2 a week per business per customer, counted from the rows.</summary>
    private static async Task CheckLimitsAsync(UnitOfWork unitOfWork, Guid customerAccountId, Guid organizationId, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            """
            SELECT count(*) FILTER (WHERE created_at > now() - interval '1 day'),
                   count(*) FILTER (WHERE organization_id = $2 AND created_at > now() - interval '7 days')
            FROM marketplace.inquiries
            WHERE customer_account_id = $1 AND created_at > now() - interval '7 days'
            """,
            customerAccountId, organizationId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        await reader.ReadAsync(cancellationToken);
        if (reader.GetInt64(0) >= InquiryRules.PerCustomerPerDay)
        {
            throw new DomainRuleViolationException(ViolationKind.TooManyRequests, "inquiry.daily_limit", "You sent the most inquiries for one day. Try again tomorrow.")
            {
                RetryAfter = TimeSpan.FromHours(1)
            };
        }

        if (reader.GetInt64(1) >= InquiryRules.PerBusinessPerWeek)
        {
            throw new DomainRuleViolationException(ViolationKind.TooManyRequests, "inquiry.business_limit", "You already contacted this business this week. Continue in the existing conversation.")
            {
                RetryAfter = TimeSpan.FromDays(1)
            };
        }
    }

    /// <summary>
    /// The customer as a person of the business (source `inquiry`), made on the first inquiry with the account's name
    /// and its email and phone (an account from phone sign-in, M-6, may have no email): what rule R-6 lets the business
    /// see, and whom the notification pipeline addresses.
    /// </summary>
    private static async Task<Guid> EnsureCustomerPersonAsync(UnitOfWork unitOfWork, Guid organizationId, Guid accountId, CancellationToken cancellationToken)
    {
        await using (var existing = unitOfWork.Command(
            "SELECT id FROM people.people WHERE organization_id = $1 AND user_account_id = $2",
            organizationId, accountId))
        {
            if (await existing.ExecuteScalarAsync(cancellationToken) is Guid found)
            {
                return found;
            }
        }

        string name;
        string? email;
        bool emailVerified;
        string? phone;
        bool phoneVerified;
        await using (var account = unitOfWork.Command(
            "SELECT display_name, email, email_verified, phone_e164, phone_verified_at IS NOT NULL FROM identity.user_accounts WHERE id = $1",
            accountId))
        await using (var reader = await account.ExecuteReaderAsync(cancellationToken))
        {
            if (!await reader.ReadAsync(cancellationToken))
            {
                throw new DomainRuleViolationException(ViolationKind.NotFound, "account.not_provisioned", "Start a session first.");
            }

            email = reader.IsDBNull(1) ? null : reader.GetString(1).ToLowerInvariant();
            var named = !reader.IsDBNull(0) && !string.IsNullOrWhiteSpace(reader.GetString(0));
            if (!named && email is null)
            {
                // An account from phone sign-in that skipped its name: the business would see only "a customer".
                throw new DomainRuleViolationException(ViolationKind.Validation, "inquiry.name_required", "Add your name before you contact a business.", "displayName");
            }

            name = named ? reader.GetString(0) : email!.Split('@')[0];
            emailVerified = reader.GetBoolean(2);
            phone = reader.IsDBNull(3) ? null : reader.GetString(3);
            phoneVerified = reader.GetBoolean(4);
        }

        var personId = Guid.CreateVersion7();
        await using (var insert = unitOfWork.Command(
            """
            INSERT INTO people.people (organization_id, id, display_name, status, user_account_id, source, created_at, updated_at)
            VALUES ($1, $2, $3, 'active', $4, 'inquiry', now(), now())
            """,
            organizationId, personId, name.Length > 120 ? name[..120] : name, accountId))
        {
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }

        if (email is not null)
        {
            await using var contact = unitOfWork.Command(
                """
                INSERT INTO people.contact_points (organization_id, id, person_id, type, value, is_primary, verified, created_at, updated_at)
                VALUES ($1, $2, $3, 'email', $4, true, $5, now(), now())
                """,
                organizationId, Guid.CreateVersion7(), personId, email, emailVerified);
            await contact.ExecuteNonQueryAsync(cancellationToken);
        }

        if (phone is not null)
        {
            await using var contact = unitOfWork.Command(
                """
                INSERT INTO people.contact_points (organization_id, id, person_id, type, value, is_primary, verified, created_at, updated_at)
                VALUES ($1, $2, $3, 'phone', $4, true, $5, now(), now())
                """,
                organizationId, Guid.CreateVersion7(), personId, phone, phoneVerified);
            await contact.ExecuteNonQueryAsync(cancellationToken);
        }

        return personId;
    }

    /// <summary>Each active owner, admin and staff member of the business hears about the inquiry (docs/56 section 2).</summary>
    private static async Task NotifyStaffAsync(UnitOfWork unitOfWork, Guid organizationId, Guid inquiryId, string kind, CancellationToken cancellationToken)
    {
        var people = new List<Guid>();
        await using (var command = unitOfWork.Command(
            """
            SELECT p.id FROM people.people p
            JOIN organizations.memberships m ON m.organization_id = p.organization_id AND m.id = p.membership_id
            WHERE p.organization_id = $1 AND p.status = 'active' AND m.status = 'active' AND m.role IN ('owner', 'admin', 'staff')
            """,
            organizationId))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                people.Add(reader.GetGuid(0));
            }
        }

        foreach (var person in people)
        {
            await NotificationRequests.WriteAsync(
                unitOfWork,
                new NotificationRequest(organizationId, person, kind, "inquiry", inquiryId, new Dictionary<string, Guid> { ["inquiryId"] = inquiryId }),
                cancellationToken);
        }
    }

    private static async Task<(int Unread, int New)> BusinessCountsAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            """
            SELECT count(*) FILTER (WHERE EXISTS (
                       SELECT 1 FROM marketplace.inquiry_messages m
                       WHERE m.organization_id = i.organization_id AND m.inquiry_id = i.id AND m.author = 'customer'
                         AND m.created_at > coalesce(i.business_read_at, '-infinity'))),
                   count(*) FILTER (WHERE i.status = 'new')
            FROM marketplace.inquiries i
            WHERE i.organization_id = $1
            """,
            organizationId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        await reader.ReadAsync(cancellationToken);
        return ((int)reader.GetInt64(0), (int)reader.GetInt64(1));
    }

    /// <summary>The organization of the caller's own inquiry, read through the customer side of row-level security.</summary>
    private async Task<Guid> OrganizationOfMineAsync(AccountSnapshot customer, Guid inquiryId, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, customer.UserAccountId, null, cancellationToken);
        await using var command = unitOfWork.Command(
            "SELECT organization_id FROM marketplace.inquiries WHERE id = $1 AND customer_account_id = $2",
            inquiryId, customer.UserAccountId);
        return await command.ExecuteScalarAsync(cancellationToken) as Guid? ?? throw NotFound();
    }

    /// <summary>The public name and slug of each business, read as the platform role: the customer is not a member.</summary>
    private async Task<Dictionary<Guid, InquiryBusinessView>> BusinessNamesAsync(Guid[] organizationIds, CancellationToken cancellationToken)
    {
        var names = new Dictionary<Guid, InquiryBusinessView>();
        if (organizationIds.Length == 0)
        {
            return names;
        }

        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        await using var command = unitOfWork.Command("SELECT id, slug, display_name FROM organizations.organizations WHERE id = ANY($1)", organizationIds);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
        {
            names[reader.GetGuid(0)] = new InquiryBusinessView(reader.GetString(1), reader.GetString(2));
        }

        return names;
    }

    private static async Task<InquiryDetailView> ReadDetailAsync(UnitOfWork unitOfWork, Guid organizationId, Guid inquiryId, string reader, CancellationToken cancellationToken)
    {
        InquiryDetailView detail;
        Guid personId;
        await using (var command = unitOfWork.Command(
            """
            SELECT i.status, i.urgency, i.preferred_time, i.neighbourhood, t.id, t.slug, t.name_he, t.licensed, c.id, c.slug, c.name_he, c.area_slug,
                   i.description, i.created_at, i.first_reply_at,
                   CASE WHEN $3 = 'customer' THEN i.business_read_at ELSE i.customer_read_at END,
                   i.customer_person_id
            FROM marketplace.inquiries i
            JOIN marketplace.trades t ON t.id = i.trade_id
            JOIN marketplace.cities c ON c.id = i.city_id
            WHERE i.organization_id = $1 AND i.id = $2
            """,
            organizationId, inquiryId, reader))
        await using (var row = await command.ExecuteReaderAsync(cancellationToken))
        {
            if (!await row.ReadAsync(cancellationToken))
            {
                throw NotFound();
            }

            detail = new InquiryDetailView(
                inquiryId,
                organizationId,
                row.GetString(0),
                row.GetString(1),
                row.IsDBNull(2) ? null : row.GetString(2),
                row.IsDBNull(3) ? null : row.GetString(3),
                new TradeView(row.GetGuid(4), row.GetString(5), row.GetString(6), row.GetBoolean(7)),
                new CityView(row.GetGuid(8), row.GetString(9), row.GetString(10), row.GetString(11)),
                row.GetString(12),
                await row.GetFieldValueAsync<DateTimeOffset>(13, cancellationToken),
                row.IsDBNull(14) ? null : await row.GetFieldValueAsync<DateTimeOffset>(14, cancellationToken),
                row.IsDBNull(15) ? null : await row.GetFieldValueAsync<DateTimeOffset>(15, cancellationToken),
                [],
                null,
                null);
            personId = row.GetGuid(16);
        }

        var messages = new List<InquiryMessageView>();
        await using (var command = unitOfWork.Command(
            $"""
            SELECT id, author, body, media_id, created_at FROM marketplace.inquiry_messages
            WHERE organization_id = $1 AND inquiry_id = $2
            ORDER BY created_at, id
            LIMIT {MessageLimit}
            """,
            organizationId, inquiryId))
        await using (var row = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await row.ReadAsync(cancellationToken))
            {
                messages.Add(new InquiryMessageView(
                    row.GetGuid(0),
                    row.GetString(1),
                    row.IsDBNull(2) ? null : row.GetString(2),
                    row.IsDBNull(3) ? null : row.GetGuid(3),
                    await row.GetFieldValueAsync<DateTimeOffset>(4, cancellationToken)));
            }
        }

        detail = detail with { Messages = messages };
        if (reader != "business")
        {
            await using var link = unitOfWork.Command(
                """
                SELECT 1 FROM marketplace.review_requests
                WHERE organization_id = $1 AND inquiry_id = $2 AND source = 'inquiry' AND used_at IS NULL AND expires_at > now()
                """,
                organizationId, inquiryId);
            return detail with { ReviewAvailable = await link.ExecuteScalarAsync(cancellationToken) is not null };
        }

        // Rule R-6: after the inquiry, the business sees who wrote and how to reach them.
        await using (var command = unitOfWork.Command(
            """
            SELECT p.display_name,
                   (SELECT cp.value FROM people.contact_points cp WHERE cp.organization_id = p.organization_id AND cp.person_id = p.id AND cp.type = 'email' ORDER BY cp.is_primary DESC LIMIT 1),
                   (SELECT cp.value FROM people.contact_points cp WHERE cp.organization_id = p.organization_id AND cp.person_id = p.id AND cp.type = 'phone' ORDER BY cp.is_primary DESC LIMIT 1)
            FROM people.people p WHERE p.organization_id = $1 AND p.id = $2
            """,
            organizationId, personId))
        await using (var row = await command.ExecuteReaderAsync(cancellationToken))
        {
            if (await row.ReadAsync(cancellationToken))
            {
                detail = detail with
                {
                    Customer = new InquiryCustomerView(row.GetString(0), row.IsDBNull(1) ? null : row.GetString(1), row.IsDBNull(2) ? null : row.GetString(2))
                };
            }
        }

        return detail;
    }

    private static InquirySummaryView ReadSummary(NpgsqlDataReader reader, string? customerName) =>
        new(
            reader.GetGuid(0),
            reader.GetGuid(1),
            reader.GetString(2),
            reader.GetString(3),
            new TradeView(reader.GetGuid(4), reader.GetString(5), reader.GetString(6), reader.GetBoolean(7)),
            new CityView(reader.GetGuid(8), reader.GetString(9), reader.GetString(10), reader.GetString(11)),
            InquiryRules.Preview(reader.IsDBNull(12) ? "תמונה" : reader.GetString(12)),
            reader.IsDBNull(13) ? "customer" : reader.GetString(13),
            reader.GetFieldValue<DateTimeOffset>(14),
            reader.GetFieldValue<DateTimeOffset>(15),
            reader.GetInt32(16),
            null,
            customerName);

    private static void RequireManager(TenantContext tenant)
    {
        if (!tenant.Has(Permissions.InquiriesManage))
        {
            throw new DomainRuleViolationException(ViolationKind.Forbidden, "permission.denied", "You can't read the business's inquiries.");
        }
    }

    private static DomainRuleViolationException NotFound() =>
        new(ViolationKind.NotFound, "inquiry.not_found", "There is no such inquiry.");

    private static DomainRuleViolationException Closed() =>
        new(ViolationKind.Conflict, "inquiry.closed", "This inquiry is closed.");

    private Task<UnitOfWork> BeginAsync(TenantContext tenant, CancellationToken cancellationToken) =>
        UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, tenant.UserAccountId, tenant.OrganizationId, cancellationToken);
}
