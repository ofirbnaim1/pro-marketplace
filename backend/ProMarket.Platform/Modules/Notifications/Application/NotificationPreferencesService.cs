using System.Globalization;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Notifications.Domain;

namespace ProMarket.Platform.Modules.Notifications.Application;

public sealed record GroupChannels(string Group, bool Inbox, bool Push);

public sealed record NotificationPreferencesView(
    IReadOnlyList<GroupChannels> Groups,
    QuietWindow? Quiet,
    QuietWindow StudioQuiet,
    string TimeZone,
    long Version);

public sealed record NotificationPreferencesChange(IReadOnlyList<GroupChannels> Groups, QuietWindow? Quiet);

public sealed record NotificationSettingsView(QuietWindow Quiet, string TimeZone, long Version);

/// <summary>
/// A person's notification preferences in one business and the business's own quiet hours (docs/30 sections 5
/// and 7). No row means the default: inbox and push on for every group, the business's quiet hours; a business without
/// settings has 22:00 to 08:00.
/// </summary>
public interface INotificationPreferencesService
{
    Task<NotificationPreferencesView> GetMineAsync(TenantContext tenant, CancellationToken cancellationToken);

    Task<NotificationPreferencesView> UpdateMineAsync(TenantContext tenant, NotificationPreferencesChange change, long? expectedVersion, CancellationToken cancellationToken);

    Task<NotificationSettingsView> GetSettingsAsync(TenantContext tenant, CancellationToken cancellationToken);

    Task<NotificationSettingsView> UpdateSettingsAsync(TenantContext tenant, QuietWindow quiet, long? expectedVersion, CancellationToken cancellationToken);
}

public sealed class NotificationPreferencesService(IDataSourceProvider dataSources) : INotificationPreferencesService
{
    public async Task<NotificationPreferencesView> GetMineAsync(TenantContext tenant, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        var person = await MyPersonAsync(unitOfWork, tenant, cancellationToken);
        return await ReadMineAsync(unitOfWork, tenant.OrganizationId, person, cancellationToken);
    }

    public async Task<NotificationPreferencesView> UpdateMineAsync(TenantContext tenant, NotificationPreferencesChange change, long? expectedVersion, CancellationToken cancellationToken)
    {
        if (change.Groups.Count < 1 || change.Groups.Count > NotificationGroups.All.Count)
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "groups.invalid", $"Send one to {NotificationGroups.All.Count} groups.", "groups");
        }

        foreach (var group in change.Groups)
        {
            if (!NotificationGroups.All.Contains(group.Group))
            {
                throw new DomainRuleViolationException(ViolationKind.Validation, "group.invalid", "Use bookings or studio.", "groups");
            }

            if (!group.Inbox)
            {
                throw new DomainRuleViolationException(ViolationKind.Validation, "preferences.inbox_required", "The inbox stays on for every group.", "groups");
            }
        }

        if (change.Groups.Select(g => g.Group).Distinct().Count() != change.Groups.Count)
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "groups.invalid", "Send each group once.", "groups");
        }

        if (change.Quiet is { } quiet && quiet.Starts == quiet.Ends)
        {
            throw QuietInvalid();
        }

        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        var person = await MyPersonAsync(unitOfWork, tenant, cancellationToken);
        // The version moves first and only from the expected one, so of two saves sent with the same If-Match the
        // second waits on the row and then finds the version gone: 409, never a silent overwrite (review on #195).
        await using (var bump = unitOfWork.Command(
            expectedVersion switch
            {
                null => """
                        INSERT INTO notifications.preference_versions (organization_id, person_id, version, updated_at) VALUES ($1, $2, 1, now())
                        ON CONFLICT (organization_id, person_id) DO UPDATE SET version = notifications.preference_versions.version + 1, updated_at = now()
                        """,
                0 => """
                     INSERT INTO notifications.preference_versions (organization_id, person_id, version, updated_at) VALUES ($1, $2, 1, now())
                     ON CONFLICT (organization_id, person_id) DO NOTHING
                     """,
                _ => "UPDATE notifications.preference_versions SET version = version + 1, updated_at = now() WHERE organization_id = $1 AND person_id = $2 AND version = $3",
            },
            expectedVersion is null or 0 ? [tenant.OrganizationId, person] : [tenant.OrganizationId, person, (int)expectedVersion.Value]))
        {
            if (await bump.ExecuteNonQueryAsync(cancellationToken) == 0)
            {
                throw Conflict();
            }
        }

        foreach (var group in change.Groups)
        {
            foreach (var (channel, enabled) in new[] { (NotificationRouter.Inbox, true), (NotificationRouter.Push, group.Push) })
            {
                await using var upsert = unitOfWork.Command(
                    """
                    INSERT INTO notifications.preferences (organization_id, person_id, "group", channel, enabled, updated_at)
                    VALUES ($1, $2, $3, $4, $5, now())
                    ON CONFLICT (organization_id, person_id, "group", channel) DO UPDATE SET enabled = $5, updated_at = now()
                    """,
                    tenant.OrganizationId, person, group.Group, channel, enabled);
                await upsert.ExecuteNonQueryAsync(cancellationToken);
            }
        }

        if (change.Quiet is { } window)
        {
            await using var upsert = unitOfWork.Command(
                """
                INSERT INTO notifications.quiet_hours (organization_id, person_id, starts_local, ends_local, updated_at)
                VALUES ($1, $2, $3, $4, now())
                ON CONFLICT (organization_id, person_id) DO UPDATE SET starts_local = $3, ends_local = $4, updated_at = now()
                """,
                tenant.OrganizationId, person, window.Starts, window.Ends);
            await upsert.ExecuteNonQueryAsync(cancellationToken);
        }
        else
        {
            await using var delete = unitOfWork.Command("DELETE FROM notifications.quiet_hours WHERE organization_id = $1 AND person_id = $2", tenant.OrganizationId, person);
            await delete.ExecuteNonQueryAsync(cancellationToken);
        }

        // Which switches, never times or anything else about the person (docs/30 section 10).
        await AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(tenant.OrganizationId, "user", tenant.UserAccountId, "preference.changed", "person", person, tenant.CorrelationId,
                new { groups = change.Groups.Select(g => new { g.Group, g.Push }), quietHours = change.Quiet is not null }),
            cancellationToken);
        var updated = await ReadMineAsync(unitOfWork, tenant.OrganizationId, person, cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return updated;
    }

    public async Task<NotificationSettingsView> GetSettingsAsync(TenantContext tenant, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        return await ReadSettingsAsync(unitOfWork, tenant.OrganizationId, cancellationToken);
    }

    public async Task<NotificationSettingsView> UpdateSettingsAsync(TenantContext tenant, QuietWindow quiet, long? expectedVersion, CancellationToken cancellationToken)
    {
        if (quiet.Starts == quiet.Ends)
        {
            throw QuietInvalid();
        }

        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        object[] values = [tenant.OrganizationId, quiet.Starts, quiet.Ends];

        // Written only from the expected version (see UpdateMineAsync): no row counts as version 0.
        await using (var write = unitOfWork.Command(
            expectedVersion switch
            {
                null => InsertSettings + " ON CONFLICT (organization_id) DO UPDATE SET " + SettingsFromParameters + ", updated_at = now(), version = notifications.studio_settings.version + 1",
                0 => InsertSettings + " ON CONFLICT (organization_id) DO NOTHING",
                _ => "UPDATE notifications.studio_settings SET " + SettingsFromParameters + ", updated_at = now(), version = version + 1 WHERE organization_id = $1 AND version = $4",
            },
            expectedVersion is null or 0 ? values : [.. values, (int)expectedVersion.Value]))
        {
            if (await write.ExecuteNonQueryAsync(cancellationToken) == 0)
            {
                throw Conflict();
            }
        }

        await AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(tenant.OrganizationId, "user", tenant.UserAccountId, "notification_settings.updated", "organization", tenant.OrganizationId, tenant.CorrelationId,
                new { quietStarts = quiet.Starts.ToString("HH:mm", CultureInfo.InvariantCulture), quietEnds = quiet.Ends.ToString("HH:mm", CultureInfo.InvariantCulture) }),
            cancellationToken);
        var updated = await ReadSettingsAsync(unitOfWork, tenant.OrganizationId, cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return updated;
    }

    private static async Task<NotificationPreferencesView> ReadMineAsync(UnitOfWork unitOfWork, Guid organizationId, Guid person, CancellationToken cancellationToken)
    {
        var push = new Dictionary<string, bool>();
        await using (var command = unitOfWork.Command(
            "SELECT \"group\", enabled FROM notifications.preferences WHERE organization_id = $1 AND person_id = $2 AND channel = 'push'",
            organizationId, person))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                push[reader.GetString(0)] = reader.GetBoolean(1);
            }
        }

        QuietWindow? quiet = null;
        await using (var command = unitOfWork.Command(
            "SELECT starts_local, ends_local FROM notifications.quiet_hours WHERE organization_id = $1 AND person_id = $2",
            organizationId, person))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            if (await reader.ReadAsync(cancellationToken))
            {
                quiet = new QuietWindow(await reader.GetFieldValueAsync<TimeOnly>(0, cancellationToken), await reader.GetFieldValueAsync<TimeOnly>(1, cancellationToken));
            }
        }

        var studio = await ReadSettingsAsync(unitOfWork, organizationId, cancellationToken);
        var version = await VersionAsync(unitOfWork, organizationId, person, cancellationToken);
        return new NotificationPreferencesView(
            [.. NotificationGroups.All.Select(g => new GroupChannels(g, true, push.GetValueOrDefault(g, true)))],
            quiet,
            studio.Quiet,
            studio.TimeZone,
            version);
    }

    private static async Task<NotificationSettingsView> ReadSettingsAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            """
            SELECT o.time_zone,
                   coalesce(s.quiet_starts_local, '22:00'), coalesce(s.quiet_ends_local, '08:00'),
                   coalesce(s.version, 0)
            FROM organizations.organizations o
            LEFT JOIN notifications.studio_settings s ON s.organization_id = o.id
            WHERE o.id = $1
            """,
            organizationId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        await reader.ReadAsync(cancellationToken);
        return new NotificationSettingsView(
            new QuietWindow(await reader.GetFieldValueAsync<TimeOnly>(1, cancellationToken), await reader.GetFieldValueAsync<TimeOnly>(2, cancellationToken)),
            reader.GetString(0),
            reader.GetInt32(3));
    }

    private const string InsertSettings =
        """
        INSERT INTO notifications.studio_settings (organization_id, quiet_starts_local, quiet_ends_local, updated_at, version)
        VALUES ($1, $2, $3, now(), 1)
        """;

    private const string SettingsFromParameters = "quiet_starts_local = $2, quiet_ends_local = $3";

    private static async Task<long> VersionAsync(UnitOfWork unitOfWork, Guid organizationId, Guid person, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            "SELECT version FROM notifications.preference_versions WHERE organization_id = $1 AND person_id = $2",
            organizationId, person);
        return await command.ExecuteScalarAsync(cancellationToken) is int version ? version : 0;
    }

    /// <summary>Preferences belong to the caller's person record in this studio; staff without one have none.</summary>
    private static async Task<Guid> MyPersonAsync(UnitOfWork unitOfWork, TenantContext tenant, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command("SELECT id FROM people.people WHERE organization_id = $1 AND membership_id = $2", tenant.OrganizationId, tenant.MembershipId);
        return await command.ExecuteScalarAsync(cancellationToken) as Guid?
            ?? throw new DomainRuleViolationException(ViolationKind.NotFound, "person.not_found", "You have no member record in this studio.");
    }

    private static DomainRuleViolationException QuietInvalid() =>
        new(ViolationKind.Validation, "quietHours.invalid", "Quiet hours need two different times.", "quietHours");

    private static DomainRuleViolationException Conflict() =>
        new(ViolationKind.Conflict, "concurrency.conflict", "Someone changed this in the meantime. Reload and try again.");

    private Task<UnitOfWork> BeginAsync(TenantContext tenant, CancellationToken cancellationToken) =>
        UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, tenant.UserAccountId, tenant.OrganizationId, cancellationToken);
}
