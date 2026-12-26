using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Marketplace.Domain;

namespace ProMarket.Platform.Modules.Marketplace.Application;

/// <summary>Contact clicks the business received in the last 30 days.</summary>
public sealed record ContactClickCounts(int Calls, int WhatsApp);

/// <summary>The owner's view of the contact phone (task CONTACT-1): the number as E.164, whether the page shows it, and the clicks.</summary>
public sealed record BusinessContactView(string? Phone, bool ShowPhone, ContactClickCounts Last30Days);

/// <summary>The owner's view of the weekly hours and the emergency flag (task HOURS-1): always seven days.</summary>
public sealed record BusinessHoursView(bool Emergency, IReadOnlyList<HoursDay> Days);

/// <summary>
/// The business's contact phone and opening hours (docs/52 section 6). The tenant is the caller's resolved membership;
/// every write needs `marketplace.page.edit`, writes an audit entry with field names only (never the number), and brings
/// the directory row (its `emergency` column) in line in the same transaction. The anonymous click counter is
/// <see cref="IContactClicks"/>.
/// </summary>
public interface IBusinessContactService
{
    Task<BusinessContactView> GetContactAsync(TenantContext tenant, CancellationToken cancellationToken);

    /// <summary>Sets the phone (any Israeli spelling; blank removes it) and whether the page shows it.</summary>
    Task<BusinessContactView> SetContactAsync(TenantContext tenant, string? phone, bool? showPhone, CancellationToken cancellationToken);

    Task<BusinessHoursView> GetHoursAsync(TenantContext tenant, CancellationToken cancellationToken);

    /// <summary>Replaces the weekly ranges and the emergency flag together.</summary>
    Task<BusinessHoursView> SetHoursAsync(TenantContext tenant, bool? emergency, IReadOnlyList<HoursDayInput?>? days, CancellationToken cancellationToken);
}

public sealed class BusinessContactService(IDataSourceProvider dataSources, TimeProvider clock) : IBusinessContactService
{
    public async Task<BusinessContactView> GetContactAsync(TenantContext tenant, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        return await ReadContactAsync(unitOfWork, tenant.OrganizationId, clock.GetUtcNow(), cancellationToken);
    }

    public async Task<BusinessContactView> SetContactAsync(TenantContext tenant, string? phone, bool? showPhone, CancellationToken cancellationToken)
    {
        RequireEditor(tenant);
        var clean = BusinessContactRules.Phone(phone);
        var show = showPhone ?? throw new DomainRuleViolationException(ViolationKind.Validation, "contact.show_required", "Say whether the page shows the phone.", "showPhone");
        BusinessContactRules.RequirePhoneToShow(clean, show);

        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        await MarketplaceService.EnsureBusinessAsync(unitOfWork, tenant.OrganizationId, cancellationToken);
        var before = await ReadContactAsync(unitOfWork, tenant.OrganizationId, clock.GetUtcNow(), cancellationToken);
        if (before.Phone == clean && before.ShowPhone == show)
        {
            return before;
        }

        await using (var update = unitOfWork.Command(
            "UPDATE marketplace.businesses SET contact_phone = $2, show_phone = $3, updated_at = now() WHERE organization_id = $1",
            tenant.OrganizationId,
            clean,
            show))
        {
            await update.ExecuteNonQueryAsync(cancellationToken);
        }

        var fields = new[] { (before.Phone != clean, "phone"), (before.ShowPhone != show, "showPhone") }.Where(f => f.Item1).Select(f => f.Item2).ToList();
        await AuditAsync(unitOfWork, tenant, "business.contact.updated", new { fields }, cancellationToken);
        var after = await ReadContactAsync(unitOfWork, tenant.OrganizationId, clock.GetUtcNow(), cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return after;
    }

    public async Task<BusinessHoursView> GetHoursAsync(TenantContext tenant, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        return await ReadHoursAsync(unitOfWork, tenant.OrganizationId, cancellationToken);
    }

    public async Task<BusinessHoursView> SetHoursAsync(TenantContext tenant, bool? emergency, IReadOnlyList<HoursDayInput?>? days, CancellationToken cancellationToken)
    {
        RequireEditor(tenant);
        var flag = emergency ?? throw new DomainRuleViolationException(ViolationKind.Validation, "hours.emergency_required", "Say whether the business offers 24/7 emergency service.", "emergency");
        var clean = OpeningHours.Clean(days);

        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        await MarketplaceService.EnsureBusinessAsync(unitOfWork, tenant.OrganizationId, cancellationToken);
        var before = await ReadHoursAsync(unitOfWork, tenant.OrganizationId, cancellationToken);
        var same = before.Emergency == flag
            && before.Days.Zip(clean).All(p => p.First.Weekday == p.Second.Weekday && p.First.Ranges.SequenceEqual(p.Second.Ranges));
        if (same)
        {
            return before;
        }

        await using (var delete = unitOfWork.Command("DELETE FROM marketplace.business_hours WHERE organization_id = $1", tenant.OrganizationId))
        {
            await delete.ExecuteNonQueryAsync(cancellationToken);
        }

        foreach (var day in clean)
        {
            foreach (var range in day.Ranges)
            {
                await using var insert = unitOfWork.Command(
                    "INSERT INTO marketplace.business_hours (organization_id, weekday, opens_minute, closes_minute) VALUES ($1, $2, $3, $4)",
                    tenant.OrganizationId,
                    (short)day.Weekday,
                    (short)range.OpensMinute,
                    (short)range.ClosesMinute);
                await insert.ExecuteNonQueryAsync(cancellationToken);
            }
        }

        await using (var update = unitOfWork.Command(
            "UPDATE marketplace.businesses SET emergency_24_7 = $2, updated_at = now() WHERE organization_id = $1",
            tenant.OrganizationId,
            flag))
        {
            await update.ExecuteNonQueryAsync(cancellationToken);
        }

        await AuditAsync(
            unitOfWork,
            tenant,
            "business.hours.updated",
            new { emergency = flag, openDays = clean.Count(d => d.Ranges.Count > 0), ranges = clean.Sum(d => d.Ranges.Count) },
            cancellationToken);
        // The directory row carries the emergency flag; the hours themselves are read live.
        await MarketplaceService.StoreListingAsync(unitOfWork, tenant.OrganizationId, "user", tenant.UserAccountId, tenant.CorrelationId, clock.GetUtcNow(), cancellationToken);
        var after = await ReadHoursAsync(unitOfWork, tenant.OrganizationId, cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return after;
    }

    private static async Task<BusinessContactView> ReadContactAsync(UnitOfWork unitOfWork, Guid organizationId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        string? phone = null;
        var show = false;
        await using (var read = unitOfWork.Command("SELECT contact_phone, show_phone FROM marketplace.businesses WHERE organization_id = $1", organizationId))
        await using (var reader = await read.ExecuteReaderAsync(cancellationToken))
        {
            if (await reader.ReadAsync(cancellationToken))
            {
                phone = reader.IsDBNull(0) ? null : reader.GetString(0);
                show = reader.GetBoolean(1);
            }
        }

        var calls = 0;
        var whatsApp = 0;
        await using (var count = unitOfWork.Command(
            """
            SELECT count(*) FILTER (WHERE kind = 'call')::int, count(*) FILTER (WHERE kind = 'whatsapp')::int
            FROM marketplace.contact_events WHERE organization_id = $1 AND occurred_at > $2
            """,
            organizationId,
            now.AddDays(-30)))
        await using (var reader = await count.ExecuteReaderAsync(cancellationToken))
        {
            if (await reader.ReadAsync(cancellationToken))
            {
                calls = reader.GetInt32(0);
                whatsApp = reader.GetInt32(1);
            }
        }

        return new BusinessContactView(phone, show, new ContactClickCounts(calls, whatsApp));
    }

    internal static async Task<BusinessHoursView> ReadHoursAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken)
    {
        var emergency = false;
        await using (var read = unitOfWork.Command("SELECT emergency_24_7 FROM marketplace.businesses WHERE organization_id = $1", organizationId))
        {
            if (await read.ExecuteScalarAsync(cancellationToken) is bool flag)
            {
                emergency = flag;
            }
        }

        var ranges = new List<(int Day, HoursRange Range)>();
        await using (var read = unitOfWork.Command(
            "SELECT weekday, opens_minute, closes_minute FROM marketplace.business_hours WHERE organization_id = $1 ORDER BY weekday, opens_minute",
            organizationId))
        await using (var reader = await read.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                ranges.Add((reader.GetInt16(0), new HoursRange(reader.GetInt16(1), reader.GetInt16(2))));
            }
        }

        return new BusinessHoursView(emergency, Week(ranges));
    }

    /// <summary>The seven days from the stored ranges.</summary>
    internal static IReadOnlyList<HoursDay> Week(IEnumerable<(int Day, HoursRange Range)> ranges) =>
        [.. Enumerable.Range(0, 7).Select(d => new HoursDay(d, [.. ranges.Where(r => r.Day == d).Select(r => r.Range)]))];

    private static void RequireEditor(TenantContext tenant)
    {
        if (!tenant.Has(Permissions.MarketplacePageEdit))
        {
            throw new DomainRuleViolationException(ViolationKind.Forbidden, "permission.denied", "Only the owner edits the business page.");
        }
    }

    private static Task AuditAsync(UnitOfWork unitOfWork, TenantContext tenant, string action, object data, CancellationToken cancellationToken) =>
        AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(tenant.OrganizationId, "user", tenant.UserAccountId, action, "business", tenant.OrganizationId, tenant.CorrelationId, data),
            cancellationToken);

    private Task<UnitOfWork> BeginAsync(TenantContext tenant, CancellationToken cancellationToken) =>
        UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, tenant.UserAccountId, tenant.OrganizationId, cancellationToken);
}

/// <summary>
/// The anonymous contact-click counter (task CONTACT-1). A click is a row of business, kind and time: no address, no
/// account, no cookie. Only a published business that shows its phone counts clicks; any other slug is a quiet no-op so
/// the route reveals nothing. Written as the platform role (nobody is signed in).
/// </summary>
public interface IContactClicks
{
    /// <summary>Counts one click; false when the business is unknown, unpublished or does not show its phone.</summary>
    Task<bool> RecordAsync(string slug, string? kind, CancellationToken cancellationToken);
}

public sealed class ContactClicks(IDataSourceProvider dataSources, TimeProvider clock) : IContactClicks
{
    public async Task<bool> RecordAsync(string slug, string? kind, CancellationToken cancellationToken)
    {
        var clean = BusinessContactRules.ClickKind(kind);
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        var business = await PublicBusinessPages.FindPublishedAsync(unitOfWork, slug, cancellationToken);
        if (business is null)
        {
            return false;
        }

        await using (var read = unitOfWork.Command("SELECT show_phone FROM marketplace.businesses WHERE organization_id = $1", business.Id))
        {
            if (await read.ExecuteScalarAsync(cancellationToken) is not true)
            {
                return false;
            }
        }

        await using (var insert = unitOfWork.Command(
            "INSERT INTO marketplace.contact_events (organization_id, id, kind, occurred_at) VALUES ($1, $2, $3, $4)",
            business.Id,
            Guid.CreateVersion7(),
            clean,
            clock.GetUtcNow()))
        {
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }

        await unitOfWork.CommitAsync(cancellationToken);
        return true;
    }
}
