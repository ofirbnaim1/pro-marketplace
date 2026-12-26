using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Marketplace.Domain;
using ProMarket.Platform.Modules.Marketplace.Infrastructure;

namespace ProMarket.Platform.Modules.Marketplace.Application;

/// <summary>A licence as its owner sees it: the number masked, the operator's reason when rejected.</summary>
public sealed record LicenceView(
    Guid Id,
    string LicenceType,
    string NumberMasked,
    string HolderName,
    DateOnly ExpiresOn,
    string Status,
    Guid? PhotoMediaId,
    string? DecisionNote,
    DateTimeOffset SubmittedAt,
    DateTimeOffset? DecidedAt);

/// <summary>One licensed trade of the business, the wording it uses, and the licence on file for it (null: none yet).</summary>
public sealed record LicenceTradeView(TradeView Trade, string? LicenceLabel, LicenceView? Licence);

public sealed record LicenceListView(IReadOnlyList<LicenceTradeView> Items, bool RequiredForListing);

/// <summary>What the owner enters; the number is encrypted before it is stored.</summary>
public sealed record LicenceDraft(Guid? TradeId, string? LicenceType, string? Number, string? HolderName, DateOnly? ExpiresOn, Guid? PhotoMediaId);

/// <summary>One licence in the operator's case: everything in full, and the manual-check hint of its trade.</summary>
public sealed record LicenceCase(
    Guid Id,
    TradeView Trade,
    string LicenceType,
    string Number,
    string HolderName,
    DateOnly ExpiresOn,
    string Status,
    Guid? PhotoMediaId,
    string? DecisionNote,
    DateTimeOffset SubmittedAt,
    DateTimeOffset? DecidedAt,
    string? CheckUrl,
    string? CheckHint);

/// <summary>The licences of one business for the operator, and its identity for signing the photo's URL.</summary>
public sealed record LicenceCaseList(Guid OrganizationId, IReadOnlyList<LicenceCase> Items);

/// <summary>
/// Trade licences and the "מורשה" badge (task TRUST-1, docs/55 section 10). The owner enters, per licensed trade, the
/// licence type, number, holder, expiry and an optional photo; the number is encrypted like the verification numbers
/// (AES-256-GCM, column `number_enc`). The operator checks it by hand against the registry named in the trade's hint
/// (no paid service is called), then approves or rejects; reading a case is audited. An approved licence in force gives
/// the badge, and rule R-1 (<see cref="BusinessLicences"/>) keeps a business with a licensed trade and no licence in
/// force out of the directory while `LICENCE_REQUIRED_FOR_LISTING` is on. The daily run (<see cref="LicenceExpiry"/>)
/// warns 30 days ahead and removes the badge at expiry.
/// </summary>
public interface ILicenceService
{
    Task<LicenceListView> ListAsync(TenantContext tenant, CancellationToken cancellationToken);

    Task<LicenceTradeView> SubmitAsync(TenantContext tenant, LicenceDraft draft, CancellationToken cancellationToken);

    Task<LicenceCaseList> CaseAsync(OperatorContext caller, Guid organizationId, CancellationToken cancellationToken);

    /// <summary>`approve` or `reject` (with a reason the owner sees).</summary>
    Task<LicenceCase> DecideAsync(OperatorContext caller, Guid organizationId, Guid licenceId, string? decision, string? reason, CancellationToken cancellationToken);
}

public sealed class LicenceService(IDataSourceProvider dataSources, IVerificationDataKeys keys, TimeProvider? clock = null) : ILicenceService
{
    private const string NumberColumn = "number_enc";

    /// <summary>An approved licence may be replaced by a renewal only this close to its end.</summary>
    private static readonly TimeSpan RenewalWindow = TimeSpan.FromDays(60);

    private readonly TimeProvider time = clock ?? TimeProvider.System;

    public async Task<LicenceListView> ListAsync(TenantContext tenant, CancellationToken cancellationToken)
    {
        RequireOwner(tenant);
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        return new LicenceListView(await ReadOwnerAsync(unitOfWork, tenant.OrganizationId, cancellationToken), LicenceRules.RequiredForListing());
    }

    public async Task<LicenceTradeView> SubmitAsync(TenantContext tenant, LicenceDraft draft, CancellationToken cancellationToken)
    {
        RequireOwner(tenant);
        var now = time.GetUtcNow();
        var clean = LicenceRules.Licence(draft.TradeId, draft.LicenceType, draft.Number, draft.HolderName, draft.ExpiresOn, draft.PhotoMediaId, IsraelToday(now));

        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        await using (var ensure = unitOfWork.Command(
            "INSERT INTO marketplace.businesses (organization_id, created_at, updated_at) VALUES ($1, now(), now()) ON CONFLICT (organization_id) DO NOTHING",
            tenant.OrganizationId))
        {
            await ensure.ExecuteNonQueryAsync(cancellationToken);
        }

        await using (var lockRow = unitOfWork.Command("SELECT 1 FROM marketplace.businesses WHERE organization_id = $1 FOR UPDATE", tenant.OrganizationId))
        {
            await lockRow.ExecuteNonQueryAsync(cancellationToken);
        }

        await using (var trade = unitOfWork.Command(
            "SELECT EXISTS (SELECT 1 FROM marketplace.business_trades bt JOIN marketplace.trades t ON t.id = bt.trade_id AND t.licensed WHERE bt.organization_id = $1 AND bt.trade_id = $2)",
            tenant.OrganizationId, clean.TradeId))
        {
            if (!(bool)(await trade.ExecuteScalarAsync(cancellationToken))!)
            {
                throw new DomainRuleViolationException(ViolationKind.Validation, "licence.trade_invalid", "Choose one of the business's trades that needs a licence.", "tradeId");
            }
        }

        Guid? existingId = null;
        Guid? previousPhoto = null;
        await using (var existing = unitOfWork.Command(
            "SELECT id, status, expires_on, photo_media_id FROM marketplace.business_licences WHERE organization_id = $1 AND trade_id = $2 FOR UPDATE",
            tenant.OrganizationId, clean.TradeId))
        await using (var reader = await existing.ExecuteReaderAsync(cancellationToken))
        {
            if (await reader.ReadAsync(cancellationToken))
            {
                existingId = reader.GetGuid(0);
                previousPhoto = reader.IsDBNull(3) ? null : reader.GetGuid(3);
                var expires = DateOnly.FromDateTime(reader.GetDateTime(2));
                if (reader.GetString(1) == "approved" && expires > IsraelToday(now).AddDays((int)RenewalWindow.TotalDays))
                {
                    throw new DomainRuleViolationException(ViolationKind.Conflict, "licence.already_approved", "This licence is approved and in force. You can submit a renewal 60 days before it ends.");
                }
            }
        }

        var photo = clean.PhotoMediaId ?? previousPhoto;
        if (clean.PhotoMediaId is { } newPhoto)
        {
            await using var check = unitOfWork.Command(
                """
                SELECT count(*) FROM media.media_objects o
                WHERE o.organization_id = $1 AND o.id = $2 AND o.purpose = 'licence_photo' AND o.owner_id = $1 AND o.created_by = $3 AND o.status = 'ready'
                  AND NOT EXISTS (SELECT 1 FROM marketplace.business_licences l WHERE l.organization_id = o.organization_id AND l.photo_media_id = o.id AND l.trade_id <> $4)
                """,
                tenant.OrganizationId, newPhoto, tenant.MembershipId, clean.TradeId);
            if ((long)(await check.ExecuteScalarAsync(cancellationToken))! != 1)
            {
                throw new DomainRuleViolationException(ViolationKind.Validation, "licence.photo_invalid", "The photo is not ready, not yours or already used.", "photoMediaId");
            }
        }

        var version = keys.CurrentVersion;
        var key = await keys.GetAsync(version, cancellationToken);
        var encrypted = VerificationCipher.Encrypt(key, clean.Number, tenant.OrganizationId, NumberColumn, version);
        var expiresOn = clean.ExpiresOn;
        Guid licenceId;
        if (existingId is { } id)
        {
            licenceId = id;
            await using var update = unitOfWork.Command(
                """
                UPDATE marketplace.business_licences
                SET licence_type = $3, number_enc = $4, key_version = $5, holder_name = $6, expires_on = $7, photo_media_id = $8, status = 'pending',
                    decision_note = NULL, submitted_at = $9, decided_at = NULL, decided_by = NULL, expiry_notice_sent_at = NULL, expired_at = NULL, updated_at = $9
                WHERE organization_id = $1 AND id = $2
                """,
                tenant.OrganizationId, id, clean.LicenceType, encrypted, (short)version, clean.HolderName, expiresOn, photo, now);
            await update.ExecuteNonQueryAsync(cancellationToken);
        }
        else
        {
            licenceId = Guid.CreateVersion7();
            await using var insert = unitOfWork.Command(
                """
                INSERT INTO marketplace.business_licences (organization_id, id, trade_id, licence_type, number_enc, key_version, holder_name, expires_on, photo_media_id, submitted_at, created_at, updated_at)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10, $10)
                """,
                tenant.OrganizationId, licenceId, clean.TradeId, clean.LicenceType, encrypted, (short)version, clean.HolderName, expiresOn, photo, now);
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }

        if (previousPhoto is { } old && photo != old)
        {
            await using var release = unitOfWork.Command(
                "UPDATE media.media_objects SET status = 'deleted', updated_at = now() WHERE organization_id = $1 AND id = $2",
                tenant.OrganizationId, old);
            await release.ExecuteNonQueryAsync(cancellationToken);
        }

        await AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(tenant.OrganizationId, "user", tenant.UserAccountId, "business.licence.submitted", "business", tenant.OrganizationId, tenant.CorrelationId, new { tradeId = clean.TradeId, licenceId, photo = photo is not null }),
            cancellationToken);
        // A resubmitted licence is pending again: the badge goes and rule R-1 is evaluated again.
        await MarketplaceService.StoreListingAsync(unitOfWork, tenant.OrganizationId, "user", tenant.UserAccountId, tenant.CorrelationId, now, cancellationToken);
        var view = (await ReadOwnerAsync(unitOfWork, tenant.OrganizationId, cancellationToken)).Single(i => i.Trade.Id == clean.TradeId);
        await unitOfWork.CommitAsync(cancellationToken);
        return view;
    }

    public async Task<LicenceCaseList> CaseAsync(OperatorContext caller, Guid organizationId, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await PlatformAsync(cancellationToken);
        var items = await ReadCasesAsync(unitOfWork, organizationId, null, cancellationToken);
        await AuditAsync(unitOfWork, caller, "business.licence.viewed_by_operator", organizationId, new { licences = items.Count }, cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return new LicenceCaseList(organizationId, items);
    }

    public async Task<LicenceCase> DecideAsync(OperatorContext caller, Guid organizationId, Guid licenceId, string? decision, string? reason, CancellationToken cancellationToken)
    {
        var status = decision switch
        {
            "approve" => "approved",
            "reject" => "rejected",
            _ => throw new DomainRuleViolationException(ViolationKind.Validation, "licence.decision_invalid", "Choose approve or reject.", "decision")
        };
        var note = reason?.Trim();
        if (status == "rejected" && (note is null || note.Length is < 5 or > 500))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "reason.length", "Write a reason of 5 to 500 characters.", "reason");
        }

        if (status == "approved")
        {
            note = null;
        }

        var now = time.GetUtcNow();
        await using var unitOfWork = await PlatformAsync(cancellationToken);
        await using (var lockRow = unitOfWork.Command(
            "SELECT status, expires_on FROM marketplace.business_licences WHERE organization_id = $1 AND id = $2 FOR UPDATE",
            organizationId, licenceId))
        await using (var reader = await lockRow.ExecuteReaderAsync(cancellationToken))
        {
            if (!await reader.ReadAsync(cancellationToken))
            {
                throw new DomainRuleViolationException(ViolationKind.NotFound, "licence.not_found", "Licence not found.");
            }

            if (reader.GetString(0) != "pending")
            {
                throw new DomainRuleViolationException(ViolationKind.Conflict, "licence.not_pending", "This licence was already decided.");
            }

            if (status == "approved" && DateOnly.FromDateTime(reader.GetDateTime(1)) < IsraelToday(now))
            {
                throw new DomainRuleViolationException(ViolationKind.Conflict, "licence.expired", "This licence has expired.");
            }
        }

        await using (var update = unitOfWork.Command(
            "UPDATE marketplace.business_licences SET status = $3, decision_note = $4, decided_at = $5, decided_by = $6, updated_at = $5 WHERE organization_id = $1 AND id = $2",
            organizationId, licenceId, status, note, now, caller.OperatorId))
        {
            await update.ExecuteNonQueryAsync(cancellationToken);
        }

        await AuditAsync(unitOfWork, caller, $"business.licence.{status}", organizationId, new { licenceId }, cancellationToken);
        await MarketplaceService.StoreListingAsync(unitOfWork, organizationId, "operator", caller.OperatorId, caller.CorrelationId, now, cancellationToken);
        await ComplaintNotices.ToOwnersAsync(unitOfWork, organizationId, "business.licence_decided", organizationId, licenceId, ["owner"], now.ToString("O"), cancellationToken, "business");
        var item = (await ReadCasesAsync(unitOfWork, organizationId, licenceId, cancellationToken)).Single();
        await unitOfWork.CommitAsync(cancellationToken);
        return item;
    }

    private static async Task<List<LicenceTradeView>> ReadOwnerAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken)
    {
        var items = new List<LicenceTradeView>();
        await using var command = unitOfWork.Command(
            """
            SELECT t.id, t.slug, t.name_he, t.licensed, t.licence_label_he,
                   l.id, l.licence_type, l.number_enc, l.key_version, l.holder_name, l.expires_on, l.status, l.photo_media_id, l.decision_note, l.submitted_at, l.decided_at
            FROM marketplace.business_trades bt
            JOIN marketplace.trades t ON t.id = bt.trade_id AND t.licensed
            LEFT JOIN marketplace.business_licences l ON l.organization_id = bt.organization_id AND l.trade_id = bt.trade_id
            WHERE bt.organization_id = $1
            ORDER BY t.position, t.slug
            """,
            organizationId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
        {
            var trade = new TradeView(reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.GetBoolean(3));
            LicenceView? licence = null;
            if (!reader.IsDBNull(5))
            {
                // The owner sees that a number is on file and its last digits' mask, never the number: the screen shows a fixed mask.
                licence = new LicenceView(
                    reader.GetGuid(5),
                    reader.GetString(6),
                    "•••••",
                    reader.GetString(9),
                    DateOnly.FromDateTime(reader.GetDateTime(10)),
                    reader.GetString(11),
                    reader.IsDBNull(12) ? null : reader.GetGuid(12),
                    reader.IsDBNull(13) ? null : reader.GetString(13),
                    reader.GetFieldValue<DateTimeOffset>(14),
                    reader.IsDBNull(15) ? null : reader.GetFieldValue<DateTimeOffset>(15));
            }

            items.Add(new LicenceTradeView(trade, reader.IsDBNull(4) ? null : reader.GetString(4), licence));
        }

        return items;
    }

    private async Task<List<LicenceCase>> ReadCasesAsync(UnitOfWork unitOfWork, Guid organizationId, Guid? licenceId, CancellationToken cancellationToken)
    {
        var rows = new List<(LicenceCase Case, byte[] Encrypted, int Version)>();
        await using (var command = unitOfWork.Command(
            """
            SELECT l.id, t.id, t.slug, t.name_he, t.licensed, l.licence_type, l.holder_name, l.expires_on, l.status, l.photo_media_id, l.decision_note,
                   l.submitted_at, l.decided_at, t.licence_check_url, t.licence_check_hint_he, l.number_enc, l.key_version
            FROM marketplace.business_licences l
            JOIN marketplace.trades t ON t.id = l.trade_id
            WHERE l.organization_id = $1 AND ($2::uuid IS NULL OR l.id = $2)
            ORDER BY l.status = 'pending' DESC, t.position, t.slug
            """,
            organizationId, licenceId))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                rows.Add((new LicenceCase(
                    reader.GetGuid(0),
                    new TradeView(reader.GetGuid(1), reader.GetString(2), reader.GetString(3), reader.GetBoolean(4)),
                    reader.GetString(5),
                    string.Empty,
                    reader.GetString(6),
                    DateOnly.FromDateTime(reader.GetDateTime(7)),
                    reader.GetString(8),
                    reader.IsDBNull(9) ? null : reader.GetGuid(9),
                    reader.IsDBNull(10) ? null : reader.GetString(10),
                    reader.GetFieldValue<DateTimeOffset>(11),
                    reader.IsDBNull(12) ? null : reader.GetFieldValue<DateTimeOffset>(12),
                    reader.IsDBNull(13) ? null : reader.GetString(13),
                    reader.IsDBNull(14) ? null : reader.GetString(14)), reader.GetFieldValue<byte[]>(15), reader.GetInt16(16)));
            }
        }

        var result = new List<LicenceCase>();
        foreach (var (item, encrypted, version) in rows)
        {
            var key = await keys.GetAsync(version, cancellationToken);
            result.Add(item with { Number = VerificationCipher.Decrypt(key, encrypted, organizationId, NumberColumn, version) });
        }

        return result;
    }

    private static DateOnly IsraelToday(DateTimeOffset now)
    {
        try
        {
            return DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(now, TimeZoneInfo.FindSystemTimeZoneById("Asia/Jerusalem")).DateTime);
        }
        catch (TimeZoneNotFoundException)
        {
            return DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(now, TimeZoneInfo.FindSystemTimeZoneById("Israel Standard Time")).DateTime);
        }
    }

    private static void RequireOwner(TenantContext tenant)
    {
        if (!tenant.Has(Permissions.MarketplacePageEdit))
        {
            throw new DomainRuleViolationException(ViolationKind.Forbidden, "permission.denied", "Only the owner manages the business's licences.");
        }
    }

    private static Task AuditAsync(UnitOfWork unitOfWork, OperatorContext caller, string action, Guid organizationId, object? data, CancellationToken cancellationToken) =>
        AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(organizationId, "operator", caller.OperatorId, action, "business", organizationId, caller.CorrelationId, data),
            cancellationToken);

    private Task<UnitOfWork> BeginAsync(TenantContext tenant, CancellationToken cancellationToken) =>
        UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, tenant.UserAccountId, tenant.OrganizationId, cancellationToken);

    private Task<UnitOfWork> PlatformAsync(CancellationToken cancellationToken) =>
        UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
}

/// <summary>
/// The daily run's licence step (task TRUST-1, docs/55 section 10.3), as the platform role: an approved licence ending
/// within 30 days warns the owners once (`business.licence_expiring`); one past its last day becomes `expired`, the badge
/// goes, rule R-1 and the directory row follow in the same transaction and the owners hear (`business.licence_expired`).
/// Safe to run twice: each step only touches rows it has not handled.
/// </summary>
public static class LicenceExpiry
{
    public static async Task<(int Warned, int Expired)> RunAsync(IDataSourceProvider dataSources, TimeProvider clock, CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        var warned = 0;
        var expired = 0;

        var soon = new List<(Guid Organization, Guid Licence, DateOnly Expires)>();
        await using (var command = unitOfWork.Command(
            $"""
            SELECT organization_id, id, expires_on FROM marketplace.business_licences
            WHERE status = 'approved' AND expiry_notice_sent_at IS NULL
              AND expires_on >= {BusinessLicences.Today} AND expires_on <= {BusinessLicences.Today} + {LicenceRules.NoticeDays}
            ORDER BY organization_id, id
            """))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                soon.Add((reader.GetGuid(0), reader.GetGuid(1), DateOnly.FromDateTime(reader.GetDateTime(2))));
            }
        }

        foreach (var (organization, licence, expires) in soon)
        {
            await using (var mark = unitOfWork.Command(
                "UPDATE marketplace.business_licences SET expiry_notice_sent_at = $3, updated_at = $3 WHERE organization_id = $1 AND id = $2 AND expiry_notice_sent_at IS NULL",
                organization, licence, now))
            {
                if (await mark.ExecuteNonQueryAsync(cancellationToken) == 0)
                {
                    continue;
                }
            }

            await ComplaintNotices.ToOwnersAsync(unitOfWork, organization, "business.licence_expiring", organization, licence, ["owner"], $"{licence:N}:{expires:yyyyMMdd}", cancellationToken, "business");
            warned++;
        }

        var ended = new List<(Guid Organization, Guid Licence)>();
        await using (var command = unitOfWork.Command(
            $"SELECT organization_id, id FROM marketplace.business_licences WHERE status = 'approved' AND expires_on < {BusinessLicences.Today} ORDER BY organization_id, id"))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                ended.Add((reader.GetGuid(0), reader.GetGuid(1)));
            }
        }

        foreach (var (organization, licence) in ended)
        {
            await using (var mark = unitOfWork.Command(
                "UPDATE marketplace.business_licences SET status = 'expired', expired_at = $3, updated_at = $3 WHERE organization_id = $1 AND id = $2 AND status = 'approved'",
                organization, licence, now))
            {
                if (await mark.ExecuteNonQueryAsync(cancellationToken) == 0)
                {
                    continue;
                }
            }

            var correlation = $"licence-expiry-{now:yyyyMMdd}-{licence:N}";
            await AuditWriter.WriteAsync(
                unitOfWork,
                new AuditEvent(organization, "system", null, "business.licence.expired", "business", organization, correlation, new { licenceId = licence }),
                cancellationToken);
            await MarketplaceService.StoreListingAsync(unitOfWork, organization, "system", null, correlation, now, cancellationToken);
            await ComplaintNotices.ToOwnersAsync(unitOfWork, organization, "business.licence_expired", organization, licence, ["owner"], $"{licence:N}:expired", cancellationToken, "business");
            expired++;
        }

        await unitOfWork.CommitAsync(cancellationToken);
        return (warned, expired);
    }
}
