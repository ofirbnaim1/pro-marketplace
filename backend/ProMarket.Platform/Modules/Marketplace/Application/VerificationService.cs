using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Marketplace.Domain;
using ProMarket.Platform.Modules.Marketplace.Infrastructure;

namespace ProMarket.Platform.Modules.Marketplace.Application;

/// <summary>The owner's view of the business's verification: the numbers masked, the operator's note when rejected.</summary>
public sealed record VerificationView(
    string Status,
    bool LicenceRequired,
    string? RegistrationNumberMasked,
    string? LicenceNumberMasked,
    DateTimeOffset? SubmittedAt,
    DateTimeOffset? DecidedAt,
    string? Note);

/// <summary>A business in the operator's verification queue; numbers in full only on <see cref="VerificationCase"/>.</summary>
public sealed record VerificationQueueItem(
    Guid OrganizationId,
    string Slug,
    string DisplayName,
    string Status,
    IReadOnlyList<TradeView> Trades,
    bool LicenceRequired,
    bool HasLicence,
    DateTimeOffset? SubmittedAt,
    DateTimeOffset? DecidedAt,
    int PendingLicences = 0);

/// <summary>One business's case as the operator checks it against the public registries; reading it is audited.</summary>
public sealed record VerificationCase(VerificationQueueItem Business, string? RegistrationNumber, string? LicenceNumber, string? Note);

/// <summary>
/// Business verification (docs/55 section 5, docs/51 journey 2.2 step 3, task M-8). The owner submits the
/// registration number and, for a licensed trade, the licence number; they are encrypted in the application
/// (AES-256-GCM, ADR-0026's pattern) and the operator opens them to check the registries by hand. The "verified" mark
/// and rule R-1's listing follow only the operator's approval; a suspended business leaves the directory at once.
/// </summary>
public interface IVerificationService
{
    Task<VerificationView> GetAsync(TenantContext tenant, CancellationToken cancellationToken);

    Task<VerificationView> SubmitAsync(TenantContext tenant, string? registrationNumber, string? licenceNumber, CancellationToken cancellationToken);

    Task<IReadOnlyList<VerificationQueueItem>> QueueAsync(string? status, CancellationToken cancellationToken);

    Task<VerificationCase> OpenAsync(OperatorContext caller, Guid organizationId, CancellationToken cancellationToken);

    /// <summary>`approve`, `reject` (with a reason the owner sees) or `suspend`.</summary>
    Task<VerificationQueueItem> DecideAsync(OperatorContext caller, Guid organizationId, string? decision, string? reason, CancellationToken cancellationToken);
}

public sealed class VerificationService(IDataSourceProvider dataSources, IVerificationDataKeys keys, TimeProvider? clock = null) : IVerificationService
{
    private const string RegistrationColumn = "registration_number_enc";
    private const string LicenceColumn = "licence_number_enc";

    private static readonly HashSet<string> Statuses = new(StringComparer.Ordinal) { "pending", "approved", "rejected", "suspended" };

    private readonly TimeProvider time = clock ?? TimeProvider.System;

    public async Task<VerificationView> GetAsync(TenantContext tenant, CancellationToken cancellationToken)
    {
        RequireOwner(tenant);
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        return await ReadOwnerViewAsync(unitOfWork, tenant.OrganizationId, cancellationToken);
    }

    public async Task<VerificationView> SubmitAsync(TenantContext tenant, string? registrationNumber, string? licenceNumber, CancellationToken cancellationToken)
    {
        RequireOwner(tenant);
        var registration = ReviewRules.RegistrationNumber(registrationNumber);
        var licence = ReviewRules.LicenceNumber(licenceNumber);

        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        await using (var ensure = unitOfWork.Command(
            "INSERT INTO marketplace.businesses (organization_id, created_at, updated_at) VALUES ($1, now(), now()) ON CONFLICT (organization_id) DO NOTHING",
            tenant.OrganizationId))
        {
            await ensure.ExecuteNonQueryAsync(cancellationToken);
        }

        string status;
        await using (var read = unitOfWork.Command("SELECT verification_status FROM marketplace.businesses WHERE organization_id = $1 FOR UPDATE", tenant.OrganizationId))
        {
            status = (string)(await read.ExecuteScalarAsync(cancellationToken))!;
        }

        if (status is "approved" or "suspended")
        {
            throw new DomainRuleViolationException(ViolationKind.Conflict, $"verification.already_{status}", "The business's verification was already decided; contact support to change it.");
        }

        if (licence is null && await LicenceRequiredAsync(unitOfWork, tenant.OrganizationId, cancellationToken) && !await HasLicenceRecordAsync(unitOfWork, tenant.OrganizationId, cancellationToken))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "verification.licence_required", "A licensed trade needs its licence number.", "licenceNumber");
        }

        var version = keys.CurrentVersion;
        var key = await keys.GetAsync(version, cancellationToken);
        await using (var update = unitOfWork.Command(
            """
            UPDATE marketplace.businesses
            SET registration_number_enc = $2, licence_number_enc = $3, verification_key_version = $4, verification_status = 'pending',
                verification_submitted_at = $5, verification_decided_at = NULL, verification_note = NULL, updated_at = $5
            WHERE organization_id = $1
            """,
            tenant.OrganizationId,
            VerificationCipher.Encrypt(key, registration, tenant.OrganizationId, RegistrationColumn, version),
            licence is null ? null : VerificationCipher.Encrypt(key, licence, tenant.OrganizationId, LicenceColumn, version),
            (short)version,
            time.GetUtcNow()))
        {
            await update.ExecuteNonQueryAsync(cancellationToken);
        }

        await AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(tenant.OrganizationId, "user", tenant.UserAccountId, "business.verification.submitted", "business", tenant.OrganizationId, tenant.CorrelationId, new { licence = licence is not null }),
            cancellationToken);
        var view = await ReadOwnerViewAsync(unitOfWork, tenant.OrganizationId, cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return view;
    }

    public async Task<IReadOnlyList<VerificationQueueItem>> QueueAsync(string? status, CancellationToken cancellationToken)
    {
        status ??= "pending";
        if (!Statuses.Contains(status))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "verification.status_invalid", "Unknown status.", "status");
        }

        await using var unitOfWork = await PlatformAsync(cancellationToken);
        return await ReadQueueAsync(unitOfWork, status, null, cancellationToken);
    }

    public async Task<VerificationCase> OpenAsync(OperatorContext caller, Guid organizationId, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await PlatformAsync(cancellationToken);
        var item = (await ReadQueueAsync(unitOfWork, null, organizationId, cancellationToken)).SingleOrDefault() ?? throw NotFound();
        byte[]? registration = null;
        byte[]? licence = null;
        int? version = null;
        string? note = null;
        await using (var command = unitOfWork.Command(
            "SELECT registration_number_enc, licence_number_enc, verification_key_version, verification_note FROM marketplace.businesses WHERE organization_id = $1",
            organizationId))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            if (await reader.ReadAsync(cancellationToken))
            {
                registration = reader.IsDBNull(0) ? null : reader.GetFieldValue<byte[]>(0);
                licence = reader.IsDBNull(1) ? null : reader.GetFieldValue<byte[]>(1);
                version = reader.IsDBNull(2) ? null : reader.GetInt16(2);
                note = reader.IsDBNull(3) ? null : reader.GetString(3);
            }
        }

        string? registrationNumber = null;
        string? licenceNumber = null;
        if (version is { } v)
        {
            var key = await keys.GetAsync(v, cancellationToken);
            registrationNumber = registration is null ? null : VerificationCipher.Decrypt(key, registration, organizationId, RegistrationColumn, v);
            licenceNumber = licence is null ? null : VerificationCipher.Decrypt(key, licence, organizationId, LicenceColumn, v);
        }

        await AuditAsync(unitOfWork, caller, "business.verification.viewed_by_operator", organizationId, null, cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return new VerificationCase(item, registrationNumber, licenceNumber, note);
    }

    public async Task<VerificationQueueItem> DecideAsync(OperatorContext caller, Guid organizationId, string? decision, string? reason, CancellationToken cancellationToken)
    {
        var status = decision switch
        {
            "approve" => "approved",
            "reject" => "rejected",
            "suspend" => "suspended",
            _ => throw new DomainRuleViolationException(ViolationKind.Validation, "verification.decision_invalid", "Choose approve, reject or suspend.", "decision")
        };
        var note = reason?.Trim();
        if (status != "approved" && (note is null || note.Length is < 5 or > 500))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "reason.length", "Write a reason of 5 to 500 characters.", "reason");
        }

        if (string.IsNullOrEmpty(note))
        {
            note = null;
        }
        else if (note.Length > 500)
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "reason.length", "Write a reason of 5 to 500 characters.", "reason");
        }

        await using var unitOfWork = await PlatformAsync(cancellationToken);
        bool submitted;
        bool hasLicence;
        await using (var read = unitOfWork.Command(
            "SELECT registration_number_enc IS NOT NULL, licence_number_enc IS NOT NULL FROM marketplace.businesses WHERE organization_id = $1 FOR UPDATE",
            organizationId))
        await using (var reader = await read.ExecuteReaderAsync(cancellationToken))
        {
            if (!await reader.ReadAsync(cancellationToken))
            {
                throw NotFound();
            }

            submitted = reader.GetBoolean(0);
            hasLicence = reader.GetBoolean(1);
        }

        if (status == "approved" && (!submitted || (!hasLicence && await LicenceRequiredAsync(unitOfWork, organizationId, cancellationToken) && !await HasLicenceRecordAsync(unitOfWork, organizationId, cancellationToken))))
        {
            throw new DomainRuleViolationException(ViolationKind.Conflict, "verification.incomplete", "The business has not submitted the numbers its trades need.");
        }

        var now = time.GetUtcNow();
        await using (var update = unitOfWork.Command(
            """
            UPDATE marketplace.businesses SET verification_status = $2, verification_decided_at = $3, verification_note = $4, updated_at = $3
            WHERE organization_id = $1
            """,
            organizationId,
            status,
            now,
            note))
        {
            await update.ExecuteNonQueryAsync(cancellationToken);
        }

        // Rule R-1 follows at once: the stored listing is recomputed with the new status.
        var page = await MarketplaceService.ReadPageAsync(unitOfWork, organizationId, cancellationToken);
        await using (var listing = unitOfWork.Command(
            "UPDATE marketplace.businesses SET listed = $2 WHERE organization_id = $1 AND listed <> $2",
            organizationId,
            page.Listed))
        {
            await listing.ExecuteNonQueryAsync(cancellationToken);
        }

        await AuditAsync(unitOfWork, caller, $"business.verification.{status}", organizationId, new { listed = page.Listed }, cancellationToken);

        // The directory follows at once: an approved business joins it, a suspended or rejected one leaves (docs/55 section 5).
        await DirectoryIndex.RefreshAsync(unitOfWork, organizationId, now, cancellationToken);
        var item = (await ReadQueueAsync(unitOfWork, null, organizationId, cancellationToken)).Single();
        await unitOfWork.CommitAsync(cancellationToken);
        return item;
    }

    private static async Task<VerificationView> ReadOwnerViewAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken)
    {
        var licenceRequired = await LicenceRequiredAsync(unitOfWork, organizationId, cancellationToken);
        await using var command = unitOfWork.Command(
            """
            SELECT verification_status, registration_number_enc IS NOT NULL, licence_number_enc IS NOT NULL, verification_submitted_at,
                   verification_decided_at, verification_note
            FROM marketplace.businesses WHERE organization_id = $1
            """,
            organizationId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
        {
            return new VerificationView("pending", licenceRequired, null, null, null, null, null);
        }

        // The owner sees that a number is on file, never the number: the screen shows a fixed mask.
        return new VerificationView(
            reader.GetString(0),
            licenceRequired,
            reader.GetBoolean(1) ? "•••••" : null,
            reader.GetBoolean(2) ? "•••••" : null,
            reader.IsDBNull(3) ? null : reader.GetFieldValue<DateTimeOffset>(3),
            reader.IsDBNull(4) ? null : reader.GetFieldValue<DateTimeOffset>(4),
            reader.IsDBNull(5) ? null : reader.GetString(5));
    }

    private static async Task<List<VerificationQueueItem>> ReadQueueAsync(UnitOfWork unitOfWork, string? status, Guid? organizationId, CancellationToken cancellationToken)
    {
        var rows = new List<(Guid Id, string Slug, string Name, string Status, bool HasLicence, DateTimeOffset? Submitted, DateTimeOffset? Decided, int PendingLicences)>();
        await using (var command = unitOfWork.Command(
            """
            SELECT o.id, o.slug, o.display_name, b.verification_status,
                   b.licence_number_enc IS NOT NULL OR EXISTS (SELECT 1 FROM marketplace.business_licences l WHERE l.organization_id = b.organization_id),
                   b.verification_submitted_at, b.verification_decided_at,
                   (SELECT count(*) FROM marketplace.business_licences l WHERE l.organization_id = b.organization_id AND l.status = 'pending')::int
            FROM marketplace.businesses b
            JOIN organizations.organizations o ON o.id = b.organization_id
            WHERE ($1::text IS NULL OR b.verification_status = $1
                   OR ($1 = 'pending' AND EXISTS (SELECT 1 FROM marketplace.business_licences l WHERE l.organization_id = b.organization_id AND l.status = 'pending')))
              AND ($2::uuid IS NULL OR b.organization_id = $2)
              AND ($2::uuid IS NOT NULL OR $1 <> 'pending' OR b.verification_submitted_at IS NOT NULL
                   OR EXISTS (SELECT 1 FROM marketplace.business_licences l WHERE l.organization_id = b.organization_id AND l.status = 'pending'))
            ORDER BY b.verification_submitted_at NULLS LAST, o.id
            LIMIT 200
            """,
            status,
            organizationId))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                rows.Add((reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.GetBoolean(4),
                    reader.IsDBNull(5) ? null : reader.GetFieldValue<DateTimeOffset>(5),
                    reader.IsDBNull(6) ? null : reader.GetFieldValue<DateTimeOffset>(6),
                    reader.GetInt32(7)));
            }
        }

        var trades = new Dictionary<Guid, List<TradeView>>();
        if (rows.Count > 0)
        {
            await using var command = unitOfWork.Command(
                """
                SELECT bt.organization_id, t.id, t.slug, t.name_he, t.licensed
                FROM marketplace.business_trades bt JOIN marketplace.trades t ON t.id = bt.trade_id
                WHERE bt.organization_id = ANY($1::uuid[])
                ORDER BY t.position, t.slug
                """,
                rows.Select(r => r.Id).ToArray());
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken))
            {
                var id = reader.GetGuid(0);
                if (!trades.TryGetValue(id, out var list))
                {
                    trades[id] = list = [];
                }

                list.Add(new TradeView(reader.GetGuid(1), reader.GetString(2), reader.GetString(3), reader.GetBoolean(4)));
            }
        }

        return [.. rows.Select(r =>
        {
            var own = trades.GetValueOrDefault(r.Id) ?? [];
            return new VerificationQueueItem(r.Id, r.Slug, r.Name, r.Status, own, own.Any(t => t.Licensed), r.HasLicence, r.Submitted, r.Decided, r.PendingLicences);
        })];
    }

    private static async Task<bool> LicenceRequiredAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            "SELECT EXISTS (SELECT 1 FROM marketplace.business_trades bt JOIN marketplace.trades t ON t.id = bt.trade_id WHERE bt.organization_id = $1 AND t.licensed)",
            organizationId);
        return (bool)(await command.ExecuteScalarAsync(cancellationToken))!;
    }

    /// <summary>Task TRUST-1: a licence entered on the licences screen counts as the licence number a licensed trade needs here.</summary>
    private static async Task<bool> HasLicenceRecordAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command("SELECT EXISTS (SELECT 1 FROM marketplace.business_licences WHERE organization_id = $1)", organizationId);
        return (bool)(await command.ExecuteScalarAsync(cancellationToken))!;
    }

    private static void RequireOwner(TenantContext tenant)
    {
        if (!tenant.Has(Permissions.MarketplacePageEdit))
        {
            throw new DomainRuleViolationException(ViolationKind.Forbidden, "permission.denied", "Only the owner manages the business's verification.");
        }
    }

    private static DomainRuleViolationException NotFound() =>
        new(ViolationKind.NotFound, "business.not_found", "Business not found.");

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
