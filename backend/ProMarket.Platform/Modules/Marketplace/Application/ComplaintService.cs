using Npgsql;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Marketplace.Domain;
using ProMarket.Platform.Modules.Notifications.Application;

namespace ProMarket.Platform.Modules.Marketplace.Application;

/// <summary>
/// One complaint as one side or the operator sees it (task TRUST-1, docs/55 section 9). The business and the operator
/// see the customer's words and photos; the customer sees their own, the business's answer and the outcome note.
/// <see cref="BusinessOpenCount"/> and <see cref="BusinessTotalCount"/> are for the operator only: a business with open
/// complaints is never penalised automatically, the operator decides.
/// </summary>
public sealed record ComplaintView(
    Guid Id,
    Guid OrganizationId,
    Guid InquiryId,
    string Category,
    string? Description,
    string Status,
    IReadOnlyList<Guid> PhotoIds,
    string? BusinessAnswer,
    DateTimeOffset? BusinessAnsweredAt,
    DateTimeOffset BusinessDueAt,
    DateTimeOffset DecisionDueAt,
    string? Outcome,
    string? OutcomeNote,
    DateTimeOffset? ClosedAt,
    DateTimeOffset CreatedAt,
    TradeView Trade,
    InquiryBusinessView? Business,
    string? CustomerName,
    int? BusinessOpenCount,
    int? BusinessTotalCount);

public sealed record ComplaintListView(IReadOnlyList<ComplaintView> Items, int OpenCount);

/// <summary>
/// Complaints about a job, a light dispute handling and not a mediation service (docs/55 section 9, terms of use
/// section 5.1). A customer reports a problem with a business they contacted through the platform; the business answers
/// once; the operator closes it with an outcome and a short note the customer sees. Nothing happens automatically to a
/// business because it has complaints. Audit entries carry ids, the category and the outcome, never the words.
/// </summary>
public interface IComplaintService
{
    Task<ComplaintView> CreateAsync(AccountSnapshot customer, string correlationId, Guid inquiryId, string? category, string? description, IReadOnlyList<Guid>? mediaIds, CancellationToken cancellationToken);

    Task<ComplaintListView> ListMineAsync(AccountSnapshot customer, Guid? inquiryId, CancellationToken cancellationToken);

    Task<ComplaintView> GetMineAsync(AccountSnapshot customer, Guid complaintId, CancellationToken cancellationToken);

    Task<ComplaintListView> ListForBusinessAsync(TenantContext tenant, string? status, CancellationToken cancellationToken);

    Task<ComplaintView> GetForBusinessAsync(TenantContext tenant, Guid complaintId, CancellationToken cancellationToken);

    /// <summary>The owner's one answer; a second answer is 409 `complaint.already_answered`.</summary>
    Task<ComplaintView> AnswerAsync(TenantContext tenant, Guid complaintId, string? answer, CancellationToken cancellationToken);

    Task<ComplaintListView> QueueAsync(string? status, CancellationToken cancellationToken);

    /// <summary>Closes an open complaint: `resolved`, `unfounded`, `referred`, `warning` or `suspension`, with a note the customer sees.</summary>
    Task<ComplaintView> DecideAsync(OperatorContext caller, Guid complaintId, string? outcome, string? note, CancellationToken cancellationToken);
}

public sealed class ComplaintService(IDataSourceProvider dataSources, TimeProvider? clock = null) : IComplaintService
{
    private readonly TimeProvider time = clock ?? TimeProvider.System;

    private const string Columns =
        """
        c.id, c.organization_id, c.inquiry_id, c.category, c.description, c.status, c.business_answer, c.business_answered_at,
        c.business_due_at, c.decision_due_at, c.outcome, c.outcome_note, c.closed_at, c.created_at,
        t.id, t.slug, t.name_he, t.licensed
        """;

    public async Task<ComplaintView> CreateAsync(
        AccountSnapshot customer, string correlationId, Guid inquiryId, string? category, string? description, IReadOnlyList<Guid>? mediaIds, CancellationToken cancellationToken)
    {
        var clean = ComplaintRules.Complaint(category, description, mediaIds);
        Guid organizationId;
        await using (var find = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, customer.UserAccountId, null, cancellationToken))
        {
            await using var command = find.Command(
                "SELECT organization_id FROM marketplace.inquiries WHERE id = $1 AND customer_account_id = $2",
                inquiryId, customer.UserAccountId);
            organizationId = await command.ExecuteScalarAsync(cancellationToken) as Guid?
                ?? throw new DomainRuleViolationException(ViolationKind.NotFound, "inquiry.not_found", "There is no such inquiry.");
        }

        var now = time.GetUtcNow();
        Guid id;
        await using (var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, customer.UserAccountId, organizationId, cancellationToken))
        {
            Guid tradeId;
            await using (var lockInquiry = unitOfWork.Command(
                "SELECT trade_id FROM marketplace.inquiries WHERE organization_id = $1 AND id = $2 AND customer_account_id = $3 FOR UPDATE",
                organizationId, inquiryId, customer.UserAccountId))
            {
                tradeId = await lockInquiry.ExecuteScalarAsync(cancellationToken) as Guid?
                    ?? throw new DomainRuleViolationException(ViolationKind.NotFound, "inquiry.not_found", "There is no such inquiry.");
            }

            await CheckLimitsAsync(unitOfWork, customer.UserAccountId, organizationId, inquiryId, now, cancellationToken);
            if (clean.MediaIds.Count > 0)
            {
                // Photos the customer sent for this inquiry: finished uploads of theirs, not on another complaint.
                await using var check = unitOfWork.Command(
                    """
                    SELECT count(*) FROM media.media_objects o
                    WHERE o.organization_id = $1 AND o.id = ANY($2) AND o.purpose = 'inquiry_photo' AND o.owner_id = $3
                      AND o.created_by = $4 AND o.status = 'ready'
                      AND NOT EXISTS (SELECT 1 FROM marketplace.complaint_photos p WHERE p.organization_id = o.organization_id AND p.media_id = o.id)
                    """,
                    organizationId, clean.MediaIds.ToArray(), inquiryId, customer.UserAccountId);
                if ((long)(await check.ExecuteScalarAsync(cancellationToken))! != clean.MediaIds.Count)
                {
                    throw new DomainRuleViolationException(ViolationKind.Validation, "complaint.photo_invalid", "A photo is not ready, not yours or already attached.", "mediaIds");
                }
            }

            id = Guid.CreateVersion7();
            try
            {
                await using var insert = unitOfWork.Command(
                    """
                    INSERT INTO marketplace.complaints (organization_id, id, inquiry_id, customer_account_id, trade_id, category, description,
                                                        business_due_at, decision_due_at, created_at, updated_at)
                    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10)
                    """,
                    organizationId, id, inquiryId, customer.UserAccountId, tradeId, clean.Category, clean.Description,
                    ComplaintRules.AddWorkingDays(now, ComplaintRules.BusinessAnswerWorkingDays),
                    ComplaintRules.AddWorkingDays(now, ComplaintRules.PlatformDecisionWorkingDays),
                    now);
                await insert.ExecuteNonQueryAsync(cancellationToken);
            }
            catch (PostgresException exception) when (exception.SqlState == PostgresErrorCodes.UniqueViolation)
            {
                throw AlreadyOpen();
            }

            for (var i = 0; i < clean.MediaIds.Count; i++)
            {
                await using var photo = unitOfWork.Command(
                    "INSERT INTO marketplace.complaint_photos (organization_id, complaint_id, media_id, position) VALUES ($1, $2, $3, $4)",
                    organizationId, id, clean.MediaIds[i], (short)i);
                await photo.ExecuteNonQueryAsync(cancellationToken);
            }

            await AuditWriter.WriteAsync(
                unitOfWork,
                new AuditEvent(organizationId, "user", customer.UserAccountId, "complaint.created", "complaint", id, correlationId, new { inquiryId, category = clean.Category, photos = clean.MediaIds.Count }),
                cancellationToken);
            await ComplaintNotices.ToOwnersAsync(unitOfWork, organizationId, "complaint.new", inquiryId, id, ["owner", "admin"], null, cancellationToken);
            await unitOfWork.CommitAsync(cancellationToken);
        }

        return await GetMineAsync(customer, id, cancellationToken);
    }

    public async Task<ComplaintListView> ListMineAsync(AccountSnapshot customer, Guid? inquiryId, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, customer.UserAccountId, null, cancellationToken);
        var items = await ReadAsync(
            unitOfWork,
            "c.customer_account_id = $1 AND ($2::uuid IS NULL OR c.inquiry_id = $2)",
            "c.created_at DESC",
            [customer.UserAccountId, inquiryId],
            cancellationToken);
        var named = await WithBusinessNamesAsync(items, cancellationToken);
        return new ComplaintListView(named, named.Count(c => c.Status == "open"));
    }

    public async Task<ComplaintView> GetMineAsync(AccountSnapshot customer, Guid complaintId, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, customer.UserAccountId, null, cancellationToken);
        var item = (await ReadAsync(unitOfWork, "c.customer_account_id = $1 AND c.id = $2", "c.created_at DESC", [customer.UserAccountId, complaintId], cancellationToken)).SingleOrDefault()
            ?? throw NotFound();
        return (await WithBusinessNamesAsync([item], cancellationToken)).Single();
    }

    public async Task<ComplaintListView> ListForBusinessAsync(TenantContext tenant, string? status, CancellationToken cancellationToken)
    {
        if (status is not (null or "open" or "closed"))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "complaint.status_invalid", "Choose open or closed.", "status");
        }

        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        var items = await ReadAsync(
            unitOfWork,
            "c.organization_id = $1 AND ($2::text IS NULL OR c.status = $2)",
            "c.created_at DESC",
            [tenant.OrganizationId, status],
            cancellationToken);
        await using var count = unitOfWork.Command("SELECT count(*) FROM marketplace.complaints WHERE organization_id = $1 AND status = 'open'", tenant.OrganizationId);
        return new ComplaintListView(items, (int)(long)(await count.ExecuteScalarAsync(cancellationToken))!);
    }

    public async Task<ComplaintView> GetForBusinessAsync(TenantContext tenant, Guid complaintId, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        return (await ReadAsync(unitOfWork, "c.organization_id = $1 AND c.id = $2", "c.created_at DESC", [tenant.OrganizationId, complaintId], cancellationToken)).SingleOrDefault()
            ?? throw NotFound();
    }

    public async Task<ComplaintView> AnswerAsync(TenantContext tenant, Guid complaintId, string? answer, CancellationToken cancellationToken)
    {
        if (!tenant.Has(Permissions.MarketplacePageEdit))
        {
            throw new DomainRuleViolationException(ViolationKind.Forbidden, "permission.denied", "Only the owner answers a complaint.");
        }

        var text = ComplaintRules.Answer(answer);
        var now = time.GetUtcNow();
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        Guid inquiryId;
        await using (var lockRow = unitOfWork.Command(
            "SELECT status, business_answer IS NOT NULL, inquiry_id FROM marketplace.complaints WHERE organization_id = $1 AND id = $2 FOR UPDATE",
            tenant.OrganizationId, complaintId))
        await using (var reader = await lockRow.ExecuteReaderAsync(cancellationToken))
        {
            if (!await reader.ReadAsync(cancellationToken))
            {
                throw NotFound();
            }

            if (reader.GetString(0) != "open")
            {
                throw new DomainRuleViolationException(ViolationKind.Conflict, "complaint.closed", "This complaint was already closed.");
            }

            if (reader.GetBoolean(1))
            {
                throw new DomainRuleViolationException(ViolationKind.Conflict, "complaint.already_answered", "You can answer a complaint once.");
            }

            inquiryId = reader.GetGuid(2);
        }

        await using (var update = unitOfWork.Command(
            "UPDATE marketplace.complaints SET business_answer = $3, business_answered_at = $4, updated_at = $4 WHERE organization_id = $1 AND id = $2",
            tenant.OrganizationId, complaintId, text, now))
        {
            await update.ExecuteNonQueryAsync(cancellationToken);
        }

        await AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(tenant.OrganizationId, "user", tenant.UserAccountId, "complaint.answered", "complaint", complaintId, tenant.CorrelationId, new { inquiryId }),
            cancellationToken);
        await ComplaintNotices.ToCustomerAsync(unitOfWork, tenant.OrganizationId, inquiryId, complaintId, "complaint.answered", cancellationToken);
        var view = (await ReadAsync(unitOfWork, "c.organization_id = $1 AND c.id = $2", "c.created_at DESC", [tenant.OrganizationId, complaintId], cancellationToken)).Single();
        await unitOfWork.CommitAsync(cancellationToken);
        return view;
    }

    public async Task<ComplaintListView> QueueAsync(string? status, CancellationToken cancellationToken)
    {
        status ??= "open";
        if (status is not ("open" or "closed"))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "complaint.status_invalid", "Choose open or closed.", "status");
        }

        await using var unitOfWork = await PlatformAsync(cancellationToken);
        var items = await ReadAsync(
            unitOfWork,
            "c.status = $1",
            status == "open" ? "c.created_at" : "c.closed_at DESC",
            [status],
            cancellationToken,
            operatorView: true,
            limit: 200);
        await using var count = unitOfWork.Command("SELECT count(*) FROM marketplace.complaints WHERE status = 'open'");
        return new ComplaintListView(items, (int)(long)(await count.ExecuteScalarAsync(cancellationToken))!);
    }

    public async Task<ComplaintView> DecideAsync(OperatorContext caller, Guid complaintId, string? outcome, string? note, CancellationToken cancellationToken)
    {
        var chosen = ComplaintRules.Outcome(outcome);
        var text = ComplaintRules.Note(note);
        var now = time.GetUtcNow();
        await using var unitOfWork = await PlatformAsync(cancellationToken);
        Guid organizationId;
        Guid inquiryId;
        await using (var lockRow = unitOfWork.Command("SELECT organization_id, inquiry_id, status FROM marketplace.complaints WHERE id = $1 FOR UPDATE", complaintId))
        await using (var reader = await lockRow.ExecuteReaderAsync(cancellationToken))
        {
            if (!await reader.ReadAsync(cancellationToken))
            {
                throw NotFound();
            }

            organizationId = reader.GetGuid(0);
            inquiryId = reader.GetGuid(1);
            if (reader.GetString(2) != "open")
            {
                throw new DomainRuleViolationException(ViolationKind.Conflict, "complaint.closed", "This complaint was already closed.");
            }
        }

        await using (var update = unitOfWork.Command(
            "UPDATE marketplace.complaints SET status = 'closed', outcome = $3, outcome_note = $4, closed_at = $5, closed_by = $6, updated_at = $5 WHERE organization_id = $1 AND id = $2",
            organizationId, complaintId, chosen, text, now, caller.OperatorId))
        {
            await update.ExecuteNonQueryAsync(cancellationToken);
        }

        if (chosen == "suspension")
        {
            // The same effect as the operator's verification decision `suspend`: out of the directory at once (rule R-1).
            await using (var suspend = unitOfWork.Command(
                "UPDATE marketplace.businesses SET verification_status = 'suspended', verification_decided_at = $2, verification_note = $3, updated_at = $2 WHERE organization_id = $1",
                organizationId, now, text))
            {
                await suspend.ExecuteNonQueryAsync(cancellationToken);
            }

            await AuditWriter.WriteAsync(
                unitOfWork,
                new AuditEvent(organizationId, "operator", caller.OperatorId, "business.verification.suspended", "business", organizationId, caller.CorrelationId, new { via = "complaint", complaintId }),
                cancellationToken);
            await MarketplaceService.StoreListingAsync(unitOfWork, organizationId, "operator", caller.OperatorId, caller.CorrelationId, now, cancellationToken);
        }

        await AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(organizationId, "operator", caller.OperatorId, "complaint.closed", "complaint", complaintId, caller.CorrelationId, new { inquiryId, outcome = chosen }),
            cancellationToken);
        await ComplaintNotices.ToCustomerAsync(unitOfWork, organizationId, inquiryId, complaintId, "complaint.closed", cancellationToken);
        await ComplaintNotices.ToOwnersAsync(unitOfWork, organizationId, "complaint.decided", inquiryId, complaintId, ["owner", "admin"], null, cancellationToken);
        var view = (await ReadAsync(unitOfWork, "c.id = $1", "c.created_at", [complaintId], cancellationToken, operatorView: true)).Single();
        await unitOfWork.CommitAsync(cancellationToken);
        return view;
    }

    /// <summary>3 complaints a day and 5 open at a time per customer; one open complaint per inquiry.</summary>
    private static async Task CheckLimitsAsync(UnitOfWork unitOfWork, Guid accountId, Guid organizationId, Guid inquiryId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            """
            SELECT count(*) FILTER (WHERE created_at > $2 - interval '1 day'),
                   count(*) FILTER (WHERE status = 'open'),
                   count(*) FILTER (WHERE status = 'open' AND organization_id = $3 AND inquiry_id = $4)
            FROM marketplace.complaints WHERE customer_account_id = $1
            """,
            accountId, now, organizationId, inquiryId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        await reader.ReadAsync(cancellationToken);
        if (reader.GetInt64(2) > 0)
        {
            throw AlreadyOpen();
        }

        if (reader.GetInt64(0) >= ComplaintRules.PerCustomerPerDay)
        {
            throw new DomainRuleViolationException(ViolationKind.TooManyRequests, "complaint.rate_limited", "Too many reports today. Try again tomorrow.")
            {
                RetryAfter = TimeSpan.FromHours(6)
            };
        }

        if (reader.GetInt64(1) >= ComplaintRules.OpenPerCustomer)
        {
            throw new DomainRuleViolationException(ViolationKind.Conflict, "complaint.too_many_open", "Wait for your open reports to be handled before sending another.");
        }
    }

    private static async Task<List<ComplaintView>> ReadAsync(
        UnitOfWork unitOfWork, string where, string order, object?[] parameters, CancellationToken cancellationToken, bool operatorView = false, int limit = 100)
    {
        var rows = new List<(ComplaintView View, string? BusinessSlug, string? BusinessName)>();
        var customerName = operatorView ? "NULL::text" : "p.display_name";
        var business = operatorView ? "o.slug, o.display_name" : "NULL::text, NULL::text";
        var counts = operatorView
            ? "(SELECT count(*) FROM marketplace.complaints x WHERE x.organization_id = c.organization_id AND x.status = 'open')::int, (SELECT count(*) FROM marketplace.complaints x WHERE x.organization_id = c.organization_id)::int"
            : "NULL::int, NULL::int";
        var joins = operatorView
            ? "JOIN organizations.organizations o ON o.id = c.organization_id"
            : "LEFT JOIN marketplace.inquiries i ON i.organization_id = c.organization_id AND i.id = c.inquiry_id LEFT JOIN people.people p ON p.organization_id = i.organization_id AND p.id = i.customer_person_id";
        await using (var command = unitOfWork.Command(
            $"""
            SELECT {Columns}, {customerName}, {business}, {counts}
            FROM marketplace.complaints c
            JOIN marketplace.trades t ON t.id = c.trade_id
            {joins}
            WHERE {where}
            ORDER BY {order}
            LIMIT {limit}
            """,
            parameters))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                var slug = reader.IsDBNull(19) ? null : reader.GetString(19);
                var name = reader.IsDBNull(20) ? null : reader.GetString(20);
                rows.Add((new ComplaintView(
                    reader.GetGuid(0),
                    reader.GetGuid(1),
                    reader.GetGuid(2),
                    reader.GetString(3),
                    reader.IsDBNull(4) ? null : reader.GetString(4),
                    reader.GetString(5),
                    [],
                    reader.IsDBNull(6) ? null : reader.GetString(6),
                    reader.IsDBNull(7) ? null : reader.GetFieldValue<DateTimeOffset>(7),
                    reader.GetFieldValue<DateTimeOffset>(8),
                    reader.GetFieldValue<DateTimeOffset>(9),
                    reader.IsDBNull(10) ? null : reader.GetString(10),
                    reader.IsDBNull(11) ? null : reader.GetString(11),
                    reader.IsDBNull(12) ? null : reader.GetFieldValue<DateTimeOffset>(12),
                    reader.GetFieldValue<DateTimeOffset>(13),
                    new TradeView(reader.GetGuid(14), reader.GetString(15), reader.GetString(16), reader.GetBoolean(17)),
                    slug is null || name is null ? null : new InquiryBusinessView(slug, name),
                    reader.IsDBNull(18) ? null : reader.GetString(18),
                    reader.IsDBNull(21) ? null : reader.GetInt32(21),
                    reader.IsDBNull(22) ? null : reader.GetInt32(22)), slug, name));
            }
        }

        var photos = new Dictionary<Guid, List<Guid>>();
        if (rows.Count > 0)
        {
            await using var read = unitOfWork.Command(
                "SELECT complaint_id, media_id FROM marketplace.complaint_photos WHERE complaint_id = ANY($1) ORDER BY position",
                rows.Select(r => r.View.Id).ToArray());
            await using var reader = await read.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken))
            {
                if (!photos.TryGetValue(reader.GetGuid(0), out var list))
                {
                    photos[reader.GetGuid(0)] = list = [];
                }

                list.Add(reader.GetGuid(1));
            }
        }

        return [.. rows.Select(r => r.View with { PhotoIds = photos.GetValueOrDefault(r.View.Id) ?? [] })];
    }

    /// <summary>The business's public name and slug, read as the platform role: the customer is not a member.</summary>
    private async Task<List<ComplaintView>> WithBusinessNamesAsync(List<ComplaintView> items, CancellationToken cancellationToken)
    {
        if (items.Count == 0)
        {
            return items;
        }

        var names = new Dictionary<Guid, InquiryBusinessView>();
        await using (var unitOfWork = await PlatformAsync(cancellationToken))
        await using (var command = unitOfWork.Command("SELECT id, slug, display_name FROM organizations.organizations WHERE id = ANY($1)", items.Select(i => i.OrganizationId).Distinct().ToArray()))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                names[reader.GetGuid(0)] = new InquiryBusinessView(reader.GetString(1), reader.GetString(2));
            }
        }

        return [.. items.Select(i => i with { Business = names.GetValueOrDefault(i.OrganizationId) ?? new InquiryBusinessView("", "עסק שאינו פעיל") })];
    }

    private static DomainRuleViolationException AlreadyOpen() =>
        new(ViolationKind.Conflict, "complaint.already_open", "There is already an open report on this inquiry.");

    private static DomainRuleViolationException NotFound() =>
        new(ViolationKind.NotFound, "complaint.not_found", "There is no such report.");

    private Task<UnitOfWork> BeginAsync(TenantContext tenant, CancellationToken cancellationToken) =>
        UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, tenant.UserAccountId, tenant.OrganizationId, cancellationToken);

    private Task<UnitOfWork> PlatformAsync(CancellationToken cancellationToken) =>
        UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
}

/// <summary>The notices of complaints and licences (task TRUST-1): inbox and push, ids only, written in the caller's transaction.</summary>
public static class ComplaintNotices
{
    /// <summary>Each active member of the business with one of <paramref name="roles"/> hears about it; <paramref name="occurrence"/> makes a repeat a new notice.</summary>
    public static async Task ToOwnersAsync(
        UnitOfWork unitOfWork, Guid organizationId, string kind, Guid subjectId, Guid dataId, IReadOnlyList<string> roles, string? occurrence, CancellationToken cancellationToken, string subjectType = "inquiry")
    {
        var people = new List<Guid>();
        await using (var command = unitOfWork.Command(
            """
            SELECT p.id FROM people.people p
            JOIN organizations.memberships m ON m.organization_id = p.organization_id AND m.id = p.membership_id
            WHERE p.organization_id = $1 AND p.status = 'active' AND m.status = 'active' AND m.role = ANY($2)
            """,
            organizationId, roles.ToArray()))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                people.Add(reader.GetGuid(0));
            }
        }

        foreach (var person in people)
        {
            var data = subjectType == "inquiry"
                ? new Dictionary<string, Guid> { ["inquiryId"] = subjectId, ["complaintId"] = dataId }
                : new Dictionary<string, Guid> { ["organizationId"] = organizationId, ["licenceId"] = dataId };
            await NotificationRequests.WriteAsync(unitOfWork, new NotificationRequest(organizationId, person, kind, subjectType, subjectId, data, occurrence), cancellationToken);
        }
    }

    /// <summary>The customer, as the inquiry's person in the business's tenant (the same address the chat's notices use).</summary>
    public static async Task ToCustomerAsync(UnitOfWork unitOfWork, Guid organizationId, Guid inquiryId, Guid complaintId, string kind, CancellationToken cancellationToken)
    {
        await using var read = unitOfWork.Command(
            "SELECT customer_person_id FROM marketplace.inquiries WHERE organization_id = $1 AND id = $2 AND customer_account_id IS NOT NULL",
            organizationId, inquiryId);
        if (await read.ExecuteScalarAsync(cancellationToken) is Guid person)
        {
            await NotificationRequests.WriteAsync(
                unitOfWork,
                new NotificationRequest(organizationId, person, kind, "inquiry", inquiryId, new Dictionary<string, Guid> { ["inquiryId"] = inquiryId, ["complaintId"] = complaintId }),
                cancellationToken);
        }
    }
}
