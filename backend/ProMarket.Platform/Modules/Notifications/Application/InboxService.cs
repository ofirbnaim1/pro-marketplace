using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Tenancy;

namespace ProMarket.Platform.Modules.Notifications.Application;

/// <summary>
/// <paramref name="Text"/> is the staff message for a `session.message` item (docs/29 section 16.2) or the text of a `studio.announcement`; null for every other kind.
/// The session fields summarize the class the item points to (S-1, board #511), read in the list's own query so a list needs no read per item.
/// </summary>
public sealed record InboxItemView(Guid Id, string Kind, Guid? SessionId, Guid? BookingId, DateTimeOffset CreatedAt, DateTimeOffset? ReadAt, DateTimeOffset? SessionStartsAt = null, string? ClassTypeName = null, string? Text = null, Guid? PassId = null, string? Title = null, string? Body = null,
    DateOnly? SessionLocalDate = null, string? SessionStatus = null, string? RoomName = null, string? InstructorName = null);

public sealed record InboxPage(IReadOnlyList<InboxItemView> Items, int UnreadCount, Guid? NextBefore);

/// <summary>A member's in-app inbox (docs/30 section 3): their own items, newest first, and marking them read.</summary>
public interface IInboxService
{
    Task<InboxPage> ListInboxAsync(TenantContext tenant, Guid? before, int limit, CancellationToken cancellationToken);

    Task MarkReadAsync(TenantContext tenant, Guid itemId, CancellationToken cancellationToken);

    Task MarkAllReadAsync(TenantContext tenant, CancellationToken cancellationToken);
}

public sealed class InboxService(IDataSourceProvider dataSources) : IInboxService
{
    public async Task<InboxPage> ListInboxAsync(TenantContext tenant, Guid? before, int limit, CancellationToken cancellationToken)
    {
        limit = Math.Clamp(limit, 1, 100);
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        var person = await MyPersonAsync(unitOfWork, tenant, cancellationToken);
        if (person is null)
        {
            return new InboxPage([], 0, null);
        }

        var items = new List<InboxItemView>();
        await using (var command = unitOfWork.Command(
            """
            SELECT i.id, i.kind, (i.data ->> 'sessionId')::uuid, (i.data ->> 'bookingId')::uuid, i.created_at, i.read_at, s.starts_at, ct.name, coalesce(m.body, a.body),
                   (i.data ->> 'passId')::uuid, coalesce(i.title, a.subject), i.body,
                   s.local_date, s.status, r.name,
                   (SELECT ip.display_name FROM people.people ip WHERE ip.organization_id = s.organization_id AND ip.membership_id = s.instructor_membership_id)
            FROM notifications.inbox_items i
            LEFT JOIN scheduling.sessions s ON s.organization_id = i.organization_id AND s.id = (i.data ->> 'sessionId')::uuid
            LEFT JOIN scheduling.class_types ct ON ct.organization_id = s.organization_id AND ct.id = s.class_type_id
            LEFT JOIN scheduling.rooms r ON r.organization_id = s.organization_id AND r.id = s.room_id
            LEFT JOIN notifications.session_messages m ON m.organization_id = i.organization_id AND m.id = (i.data ->> 'messageId')::uuid
            LEFT JOIN notifications.announcements a ON a.organization_id = i.organization_id AND a.id = (i.data ->> 'announcementId')::uuid
            WHERE i.organization_id = $1 AND i.person_id = $2 AND ($3::uuid IS NULL OR i.id < $3)
            ORDER BY i.id DESC
            LIMIT $4
            """,
            tenant.OrganizationId, person, before, limit + 1))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                items.Add(new InboxItemView(
                    reader.GetGuid(0),
                    reader.GetString(1),
                    await reader.IsDBNullAsync(2, cancellationToken) ? null : reader.GetGuid(2),
                    await reader.IsDBNullAsync(3, cancellationToken) ? null : reader.GetGuid(3),
                    await reader.GetFieldValueAsync<DateTimeOffset>(4, cancellationToken),
                    await reader.IsDBNullAsync(5, cancellationToken) ? null : await reader.GetFieldValueAsync<DateTimeOffset>(5, cancellationToken),
                    await reader.IsDBNullAsync(6, cancellationToken) ? null : await reader.GetFieldValueAsync<DateTimeOffset>(6, cancellationToken),
                    await reader.IsDBNullAsync(7, cancellationToken) ? null : reader.GetString(7),
                    await reader.IsDBNullAsync(8, cancellationToken) ? null : reader.GetString(8),
                    await reader.IsDBNullAsync(9, cancellationToken) ? null : reader.GetGuid(9),
                    await reader.IsDBNullAsync(10, cancellationToken) ? null : reader.GetString(10),
                    await reader.IsDBNullAsync(11, cancellationToken) ? null : reader.GetString(11),
                    await reader.IsDBNullAsync(12, cancellationToken) ? null : await reader.GetFieldValueAsync<DateOnly>(12, cancellationToken),
                    await reader.IsDBNullAsync(13, cancellationToken) ? null : reader.GetString(13),
                    await reader.IsDBNullAsync(14, cancellationToken) ? null : reader.GetString(14),
                    await reader.IsDBNullAsync(15, cancellationToken) ? null : reader.GetString(15)));
            }
        }

        await using var unread = unitOfWork.Command(
            "SELECT count(*)::int FROM notifications.inbox_items WHERE organization_id = $1 AND person_id = $2 AND read_at IS NULL",
            tenant.OrganizationId, person);
        var unreadCount = (int)(await unread.ExecuteScalarAsync(cancellationToken))!;
        var page = items.Take(limit).ToList();
        return new InboxPage(page, unreadCount, items.Count > limit ? page[^1].Id : null);
    }

    public async Task MarkReadAsync(TenantContext tenant, Guid itemId, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        var person = await MyPersonAsync(unitOfWork, tenant, cancellationToken);
        await using var update = unitOfWork.Command(
            "UPDATE notifications.inbox_items SET read_at = coalesce(read_at, now()) WHERE organization_id = $1 AND id = $2 AND person_id = $3",
            tenant.OrganizationId, itemId, person);
        if (await update.ExecuteNonQueryAsync(cancellationToken) == 0)
        {
            throw new DomainRuleViolationException(ViolationKind.NotFound, "notification.not_found", "Notification not found.");
        }

        await unitOfWork.CommitAsync(cancellationToken);
    }

    public async Task MarkAllReadAsync(TenantContext tenant, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        var person = await MyPersonAsync(unitOfWork, tenant, cancellationToken);
        await using (var update = unitOfWork.Command(
            "UPDATE notifications.inbox_items SET read_at = now() WHERE organization_id = $1 AND person_id = $2 AND read_at IS NULL",
            tenant.OrganizationId, person))
        {
            await update.ExecuteNonQueryAsync(cancellationToken);
        }

        await unitOfWork.CommitAsync(cancellationToken);
    }

    private static async Task<Guid?> MyPersonAsync(UnitOfWork unitOfWork, TenantContext tenant, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command("SELECT id FROM people.people WHERE organization_id = $1 AND membership_id = $2", tenant.OrganizationId, tenant.MembershipId);
        return await command.ExecuteScalarAsync(cancellationToken) as Guid?;
    }

    private Task<UnitOfWork> BeginAsync(TenantContext tenant, CancellationToken cancellationToken) =>
        UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, tenant.UserAccountId, tenant.OrganizationId, cancellationToken);
}
