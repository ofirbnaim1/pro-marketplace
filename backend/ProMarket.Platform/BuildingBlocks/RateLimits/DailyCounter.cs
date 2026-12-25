using System.Security.Cryptography;
using System.Text;
using ProMarket.Platform.BuildingBlocks.Persistence;

namespace ProMarket.Platform.BuildingBlocks.RateLimits;

/// <summary>
/// A counter per UTC day for a client in a bucket (OPS-1): the hourly <see cref="IClientRateLimiter"/> stops a burst,
/// this one bounds what a slow attacker, or all attackers together, can make the platform pay for in a day (message
/// sends). It decides nothing: the caller compares the count with its cap.
/// </summary>
public interface IDailyCounter
{
    /// <summary>Counts one more hit of <paramref name="client"/> in <paramref name="bucket"/> today and answers today's total.</summary>
    Task<int> HitAsync(string bucket, string client, CancellationToken cancellationToken);
}

/// <summary>
/// Keeps the day's counts in `identity.rate_counters` (no new table): the window starts at 00:00 UTC, and the key is a
/// SHA-256 of bucket and client, so no phone number or address is stored. The hourly limiter's cleanup removes rows
/// older than a day, which never touches today's.
/// </summary>
public sealed class DailyCounter(IDataSourceProvider dataSources, TimeProvider clock) : IDailyCounter
{
    public async Task<int> HitAsync(string bucket, string client, CancellationToken cancellationToken)
    {
        var start = DayStart(clock.GetUtcNow());
        var key = SHA256.HashData(Encoding.UTF8.GetBytes($"daily|{bucket}|{client}"));

        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, null, null, cancellationToken);
        int hits;
        await using (var count = unitOfWork.Command(
            """
            INSERT INTO identity.rate_counters (bucket, client_key, window_start, hits) VALUES ($1, $2, $3, 1)
            ON CONFLICT (bucket, client_key, window_start) DO UPDATE SET hits = identity.rate_counters.hits + 1
            RETURNING hits
            """,
            bucket, key, start))
        {
            hits = (int)(await count.ExecuteScalarAsync(cancellationToken))!;
        }

        await unitOfWork.CommitAsync(cancellationToken);
        return hits;
    }

    /// <summary>00:00 UTC of the day <paramref name="now"/> falls in.</summary>
    public static DateTimeOffset DayStart(DateTimeOffset now) => new(now.UtcDateTime.Date, TimeSpan.Zero);
}
