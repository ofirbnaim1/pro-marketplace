using ProMarket.IntegrationTests.DatabaseMigrator;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Notifications.Application;

namespace ProMarket.IntegrationTests.Api;

/// <summary>
/// A notice for a member written the way domain code writes one (the inbox item, the request and the inbox delivery).
/// The inquiry code that writes `inquiry.reply` is exercised by its own flows; the flows that cover templates and
/// delivery write the notice here, the way domain code does.
/// </summary>
internal static class NotificationRows
{
    /// <summary>Returns the request id.</summary>
    public static async Task<Guid> NoticeAsync(MigratedDatabase db, Guid organizationId, Guid personId, string kind = "inquiry.reply")
    {
        Guid? item;
        await using (var unitOfWork = await UnitOfWork.BeginAsync(db, DatabaseRole.Platform, null, null, CancellationToken.None))
        {
            item = await NotificationRequests.WriteAsync(
                unitOfWork,
                new NotificationRequest(organizationId, personId, kind, "person", personId, new Dictionary<string, Guid>()),
                CancellationToken.None);
            await unitOfWork.CommitAsync(CancellationToken.None);
        }

        return (Guid)(await db.AsMasterAsync("SELECT request_id FROM notifications.inbox_items WHERE id = $1", item!.Value))!;
    }
}
