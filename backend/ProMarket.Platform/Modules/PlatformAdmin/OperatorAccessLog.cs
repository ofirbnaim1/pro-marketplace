using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Tenancy;

namespace ProMarket.Platform.Modules.PlatformAdmin;

/// <summary>One call to an operator route, as the log keeps it: ids and names only.</summary>
/// <param name="Action">The route's stable name (for example `platformGetOrganization`), never a URL with values.</param>
/// <param name="Route">The route template (`/api/v1/platform/organizations/{organizationId}`), without values or query string.</param>
public sealed record OperatorAccessEntry(string Action, string Method, string Route, string? TargetType, Guid? TargetId, string Outcome);

public sealed record OperatorAccessLogItem(
    Guid Id,
    DateTimeOffset OccurredAt,
    string OperatorEmail,
    string Action,
    string Method,
    string Route,
    string? TargetType,
    Guid? TargetId,
    string Outcome);

public sealed record OperatorAccessLogPage(IReadOnlyList<OperatorAccessLogItem> Items, Guid? NextBefore);

/// <summary>
/// Who looked at or changed which business or customer record (SEC-3, Data Security Regulations 2017 on access
/// logging). One row per call to an operator route, written before the work runs; it never holds a request body,
/// a query string, message text or a phone number. Append-only for the platform role.
/// </summary>
public interface IOperatorAccessLog
{
    Task WriteAsync(OperatorContext caller, OperatorAccessEntry entry, CancellationToken cancellationToken);

    Task<OperatorAccessLogPage> ListAsync(Guid? before, Guid? targetId, int limit, CancellationToken cancellationToken);
}

public sealed class OperatorAccessLog(IDataSourceProvider dataSources) : IOperatorAccessLog
{
    public async Task WriteAsync(OperatorContext caller, OperatorAccessEntry entry, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await BeginAsync(cancellationToken);
        await using var insert = unitOfWork.Command(
            """
            INSERT INTO platform_admin.operator_access_log (id, occurred_at, operator_id, action, method, route, target_type, target_id, outcome, correlation_id)
            VALUES ($1, now(), $2, $3, $4, $5, $6, $7, $8, $9)
            """,
            Guid.CreateVersion7(), caller.OperatorId, entry.Action, entry.Method, entry.Route, entry.TargetType, entry.TargetId, entry.Outcome, caller.CorrelationId);
        await insert.ExecuteNonQueryAsync(cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
    }

    public async Task<OperatorAccessLogPage> ListAsync(Guid? before, Guid? targetId, int limit, CancellationToken cancellationToken)
    {
        limit = Math.Clamp(limit, 1, 100);
        var items = new List<OperatorAccessLogItem>();
        await using (var unitOfWork = await BeginAsync(cancellationToken))
        {
            await using var command = unitOfWork.Command(
                """
                SELECT l.id, l.occurred_at, coalesce(o.email, ''), l.action, l.method, l.route, l.target_type, l.target_id, l.outcome
                FROM platform_admin.operator_access_log l
                LEFT JOIN platform_admin.operators o ON o.id = l.operator_id
                WHERE ($1::uuid IS NULL OR l.id < $1) AND ($2::uuid IS NULL OR l.target_id = $2)
                ORDER BY l.id DESC
                LIMIT $3
                """,
                before, targetId, limit + 1);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken))
            {
                items.Add(new OperatorAccessLogItem(
                    reader.GetGuid(0),
                    await reader.GetFieldValueAsync<DateTimeOffset>(1, cancellationToken),
                    reader.GetString(2),
                    reader.GetString(3),
                    reader.GetString(4),
                    reader.GetString(5),
                    await reader.IsDBNullAsync(6, cancellationToken) ? null : reader.GetString(6),
                    await reader.IsDBNullAsync(7, cancellationToken) ? null : reader.GetGuid(7),
                    reader.GetString(8)));
            }
        }

        var page = items.Take(limit).ToList();
        return new OperatorAccessLogPage(page, items.Count > limit ? page[^1].Id : null);
    }

    private Task<UnitOfWork> BeginAsync(CancellationToken cancellationToken) =>
        UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
}
