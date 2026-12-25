using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Notifications.Infrastructure;

namespace ProMarket.Platform.Modules.Notifications.Application;

/// <summary>A customer's account-level choice: push for replies to their inquiries and for review requests.</summary>
public sealed record AccountNotificationPreferencesView(bool InquiryRepliesPush, bool ReviewRequestsPush, long Version);

/// <summary>
/// The notification preferences and push devices of a marketplace customer, for every business at once (migration
/// 0130, docs/56 section 1.6). A customer needs no membership: the inbox (the inquiry chat and the in-app list) is
/// always on, and push for `inquiry.reply` and `review.request` follows these switches. No row means both on.
/// </summary>
public interface IAccountNotificationService
{
    Task<AccountNotificationPreferencesView> GetPreferencesAsync(AccountSnapshot account, CancellationToken cancellationToken);

    Task<AccountNotificationPreferencesView> UpdatePreferencesAsync(AccountSnapshot account, bool inquiryRepliesPush, bool reviewRequestsPush, long? expectedVersion, CancellationToken cancellationToken);

    Task<IReadOnlyList<PushSubscriptionView>> ListDevicesAsync(AccountSnapshot account, CancellationToken cancellationToken);

    /// <summary>Returns the device and whether it is new; the same endpoint again returns the existing one.</summary>
    Task<(PushSubscriptionView Subscription, bool Created)> AddDeviceAsync(AccountSnapshot account, string? endpoint, string? p256dh, string? auth, string? deviceLabel, CancellationToken cancellationToken);

    Task RemoveDeviceAsync(AccountSnapshot account, Guid subscriptionId, CancellationToken cancellationToken);
}

public sealed class AccountNotificationService(IDataSourceProvider dataSources) : IAccountNotificationService
{
    public async Task<AccountNotificationPreferencesView> GetPreferencesAsync(AccountSnapshot account, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await BeginAsync(account, cancellationToken);
        return await ReadAsync(unitOfWork, account.UserAccountId, cancellationToken);
    }

    public async Task<AccountNotificationPreferencesView> UpdatePreferencesAsync(AccountSnapshot account, bool inquiryRepliesPush, bool reviewRequestsPush, long? expectedVersion, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await BeginAsync(account, cancellationToken);
        // Written only from the expected version, like the per-business preferences: no row counts as version 0.
        await using (var write = unitOfWork.Command(
            expectedVersion switch
            {
                null => """
                        INSERT INTO notifications.account_preferences (user_account_id, inquiry_replies_push, review_requests_push, version, updated_at)
                        VALUES ($1, $2, $3, 1, now())
                        ON CONFLICT (user_account_id) DO UPDATE SET inquiry_replies_push = $2, review_requests_push = $3,
                            version = notifications.account_preferences.version + 1, updated_at = now()
                        """,
                0 => """
                     INSERT INTO notifications.account_preferences (user_account_id, inquiry_replies_push, review_requests_push, version, updated_at)
                     VALUES ($1, $2, $3, 1, now())
                     ON CONFLICT (user_account_id) DO NOTHING
                     """,
                _ => """
                     UPDATE notifications.account_preferences SET inquiry_replies_push = $2, review_requests_push = $3, version = version + 1, updated_at = now()
                     WHERE user_account_id = $1 AND version = $4
                     """,
            },
            expectedVersion is null or 0
                ? [account.UserAccountId, inquiryRepliesPush, reviewRequestsPush]
                : [account.UserAccountId, inquiryRepliesPush, reviewRequestsPush, (int)expectedVersion.Value]))
        {
            if (await write.ExecuteNonQueryAsync(cancellationToken) == 0)
            {
                throw new DomainRuleViolationException(ViolationKind.Conflict, "concurrency.conflict", "Someone changed this in the meantime. Reload and try again.");
            }
        }

        var updated = await ReadAsync(unitOfWork, account.UserAccountId, cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return updated;
    }

    public async Task<IReadOnlyList<PushSubscriptionView>> ListDevicesAsync(AccountSnapshot account, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await BeginAsync(account, cancellationToken);
        return await ListAsync(unitOfWork, account.UserAccountId, null, cancellationToken);
    }

    public async Task<(PushSubscriptionView Subscription, bool Created)> AddDeviceAsync(AccountSnapshot account, string? endpoint, string? p256dh, string? auth, string? deviceLabel, CancellationToken cancellationToken)
    {
        if (endpoint is null || !PushEndpoints.IsAllowed(endpoint))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "push.endpoint_invalid", "This is not a browser push service address.", "endpoint");
        }

        if (p256dh is null || auth is null || !PushSubscriptionService.KeysValid(p256dh, auth))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "push.keys_invalid", "The subscription keys do not decode.", "keys");
        }

        var label = (deviceLabel ?? "").Trim();
        if (label.Length is < 1 or > 60)
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "deviceLabel.invalid", "Use 1 to 60 characters.", "deviceLabel");
        }

        await using var unitOfWork = await BeginAsync(account, cancellationToken);
        var existing = await ListAsync(unitOfWork, account.UserAccountId, endpoint, cancellationToken);
        if (existing.Count == 1)
        {
            return (existing[0], false);
        }

        await using (var insert = unitOfWork.Command(
            "INSERT INTO notifications.account_push_subscriptions (user_account_id, id, endpoint, p256dh, auth, device_label, created_at) VALUES ($1, $2, $3, $4, $5, $6, now())",
            account.UserAccountId, Guid.CreateVersion7(), endpoint, p256dh, auth, label))
        {
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }

        await using (var trim = unitOfWork.Command(
            """
            DELETE FROM notifications.account_push_subscriptions
            WHERE user_account_id = $1 AND id NOT IN (
                SELECT id FROM notifications.account_push_subscriptions WHERE user_account_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2)
            """,
            account.UserAccountId, PushSubscriptionService.MaxDevices))
        {
            await trim.ExecuteNonQueryAsync(cancellationToken);
        }

        var created = (await ListAsync(unitOfWork, account.UserAccountId, endpoint, cancellationToken)).Single();
        await unitOfWork.CommitAsync(cancellationToken);
        return (created, true);
    }

    public async Task RemoveDeviceAsync(AccountSnapshot account, Guid subscriptionId, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await BeginAsync(account, cancellationToken);
        await using (var delete = unitOfWork.Command(
            "DELETE FROM notifications.account_push_subscriptions WHERE user_account_id = $1 AND id = $2",
            account.UserAccountId, subscriptionId))
        {
            if (await delete.ExecuteNonQueryAsync(cancellationToken) == 0)
            {
                throw new DomainRuleViolationException(ViolationKind.NotFound, "push_subscription.not_found", "Device not found.");
            }
        }

        await unitOfWork.CommitAsync(cancellationToken);
    }

    private static async Task<AccountNotificationPreferencesView> ReadAsync(UnitOfWork unitOfWork, Guid accountId, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            "SELECT inquiry_replies_push, review_requests_push, version FROM notifications.account_preferences WHERE user_account_id = $1",
            accountId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        return await reader.ReadAsync(cancellationToken)
            ? new AccountNotificationPreferencesView(reader.GetBoolean(0), reader.GetBoolean(1), reader.GetInt32(2))
            : new AccountNotificationPreferencesView(true, true, 0);
    }

    private static async Task<IReadOnlyList<PushSubscriptionView>> ListAsync(UnitOfWork unitOfWork, Guid accountId, string? endpoint, CancellationToken cancellationToken)
    {
        var items = new List<PushSubscriptionView>();
        await using var command = unitOfWork.Command(
            """
            SELECT id, device_label, created_at, last_success_at FROM notifications.account_push_subscriptions
            WHERE user_account_id = $1 AND ($2::text IS NULL OR endpoint = $2)
            ORDER BY created_at DESC, id DESC
            """,
            accountId, endpoint);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
        {
            items.Add(new PushSubscriptionView(
                reader.GetGuid(0),
                reader.GetString(1),
                await reader.GetFieldValueAsync<DateTimeOffset>(2, cancellationToken),
                await reader.IsDBNullAsync(3, cancellationToken) ? null : await reader.GetFieldValueAsync<DateTimeOffset>(3, cancellationToken)));
        }

        return items;
    }

    private Task<UnitOfWork> BeginAsync(AccountSnapshot account, CancellationToken cancellationToken) =>
        UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, account.UserAccountId, null, cancellationToken);
}
