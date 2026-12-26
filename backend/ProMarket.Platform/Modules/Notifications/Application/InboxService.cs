using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Tenancy;

namespace ProMarket.Platform.Modules.Notifications.Application;

/// <summary><paramref name="Text"/> is the text of a `studio.announcement`; null for every other kind.</summary>
public sealed record InboxItemView(Guid Id, string Kind, DateTimeOffset CreatedAt, DateTimeOffset? ReadAt, string? Text = null, string? Title = null, string? Body = null);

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
            SELECT i.id, i.kind, i.created_at, i.read_at, a.body, coalesce(i.title, a.subject), i.body
            FROM notifications.inbox_items i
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
                    await reader.GetFieldValueAsync<DateTimeOffset>(2, cancellationToken),
                    await reader.IsDBNullAsync(3, cancellationToken) ? null : await reader.GetFieldValueAsync<DateTimeOffset>(3, cancellationToken),
                    Text: await reader.IsDBNullAsync(4, cancellationToken) ? null : reader.GetString(4),
                    Title: await reader.IsDBNullAsync(5, cancellationToken) ? null : reader.GetString(5),
                    Body: await reader.IsDBNullAsync(6, cancellationToken) ? null : reader.GetString(6)));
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
