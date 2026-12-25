using ProMarket.Platform.BuildingBlocks.Persistence;

namespace ProMarket.Platform.Modules.PlatformAdmin;

/// <summary>One kind of work waiting for a human: how many items and since when the oldest has waited.</summary>
public sealed record OperatorQueueEntry(string Key, int Count, DateTimeOffset? OldestAt);

/// <summary>Everything waiting on the operator, one entry per kind, in the order the screen shows them.</summary>
public sealed record OperatorWorkload(IReadOnlyList<OperatorQueueEntry> Entries, int Total);

/// <summary>
/// The operator's single list of what needs a human (task OPS-2): verifications waiting, reviews held or reported,
/// new feature ideas, subscriptions past due or restricted, billing webhooks that failed and businesses that signed up
/// a week ago and are still not listed. Counts and ages only, no personal data; each kind links to its own screen.
/// Read as the platform role in one statement.
/// </summary>
public interface IOperatorQueueService
{
    Task<OperatorWorkload> GetAsync(CancellationToken cancellationToken);
}

public sealed class OperatorQueueService(IDataSourceProvider dataSources, TimeProvider? clock = null) : IOperatorQueueService
{
    /// <summary>The keys, in screen order; the screen maps each to a label and a route.</summary>
    public static readonly IReadOnlyList<string> Keys =
        ["verifications", "reviews", "ideas", "subscriptions", "webhooks", "unlisted"];

    /// <summary>A business that signed up and is still not listed after this long needs a nudge from the operator.</summary>
    public static readonly TimeSpan UnlistedAfter = TimeSpan.FromDays(7);

    /// <summary>A webhook not processed after this long counts as failed too (the handler crashed before it recorded the outcome).</summary>
    public static readonly TimeSpan WebhookStuckAfter = TimeSpan.FromMinutes(10);

    private readonly TimeProvider time = clock ?? TimeProvider.System;

    public async Task<OperatorWorkload> GetAsync(CancellationToken cancellationToken)
    {
        var now = time.GetUtcNow();
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        await using var command = unitOfWork.Command(
            """
            SELECT 'verifications', count(*)::int, min(verification_submitted_at)
            FROM marketplace.businesses WHERE verification_status = 'pending' AND verification_submitted_at IS NOT NULL
            UNION ALL
            SELECT 'reviews', count(*)::int, min(since) FROM (
                SELECT coalesce((SELECT min(p.created_at) FROM marketplace.review_reports p
                                 WHERE p.organization_id = r.organization_id AND p.review_id = r.id AND p.decided_at IS NULL), r.created_at) AS since
                FROM marketplace.reviews r
                WHERE r.status = 'held' OR EXISTS (SELECT 1 FROM marketplace.review_reports p
                                                    WHERE p.organization_id = r.organization_id AND p.review_id = r.id AND p.decided_at IS NULL)
            ) reviews_waiting
            UNION ALL
            SELECT 'ideas', count(*)::int, min(created_at) FROM marketplace.feature_ideas WHERE status = 'new'
            UNION ALL
            SELECT 'subscriptions', count(*)::int, min(coalesce(restricted_at, updated_at))
            FROM billing.subscriptions WHERE state IN ('past_due', 'restricted')
            UNION ALL
            SELECT 'webhooks', count(*)::int, min(received_at)
            FROM billing.webhook_inbox WHERE error IS NOT NULL OR (processed_at IS NULL AND received_at < $1)
            UNION ALL
            SELECT 'unlisted', count(*)::int, min(o.created_at)
            FROM organizations.organizations o
            LEFT JOIN marketplace.businesses b ON b.organization_id = o.id
            WHERE o.status = 'active' AND o.created_at <= $2 AND coalesce(b.listed, false) = false
            """,
            now - WebhookStuckAfter,
            now - UnlistedAfter);
        var found = new Dictionary<string, OperatorQueueEntry>(StringComparer.Ordinal);
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                var key = reader.GetString(0);
                found[key] = new OperatorQueueEntry(key, reader.GetInt32(1), reader.IsDBNull(2) ? null : reader.GetFieldValue<DateTimeOffset>(2));
            }
        }

        var entries = Keys.Select(k => found.GetValueOrDefault(k) ?? new OperatorQueueEntry(k, 0, null)).ToList();
        return new OperatorWorkload(entries, entries.Sum(e => e.Count));
    }
}
