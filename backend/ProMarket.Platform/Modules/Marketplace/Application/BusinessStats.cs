using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Marketplace.Domain;

namespace ProMarket.Platform.Modules.Marketplace.Application;

/// <summary>What the public page counts (migration 0170): a page opened, or a visitor starting to contact the business.</summary>
public static class BusinessStatEvents
{
    public const string View = "view";
    public const string Contact = "contact";

    /// <summary>The event named by the beacon; anything unknown counts as a view, since the beacon never fails a page.</summary>
    public static string Of(string? text) => string.Equals(text, Contact, StringComparison.Ordinal) ? Contact : View;
}

/// <summary>Counts visits to a published business page without keeping anything about the visitor.</summary>
public interface IBusinessStats
{
    /// <summary>
    /// Adds one to today's counter of a published business. An unknown or unpublished slug counts nothing and says
    /// nothing, so the beacon cannot be used to tell the two apart.
    /// </summary>
    Task RecordAsync(string slug, string eventName, CancellationToken cancellationToken);
}

/// <summary>
/// Reads and writes as the platform role, since the visitor has no tenant (like <see cref="PublicBusinessPages"/>).
/// Stores a day and two counters per business: never an address, a user agent, a cookie or an account.
/// </summary>
public sealed class BusinessStats(IDataSourceProvider dataSources, TimeProvider? clock = null) : IBusinessStats
{
    private readonly TimeProvider time = clock ?? TimeProvider.System;

    public async Task RecordAsync(string slug, string eventName, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        if (await PublicBusinessPages.FindPublishedAsync(unitOfWork, slug, cancellationToken) is not { } business)
        {
            return;
        }

        var contact = eventName == BusinessStatEvents.Contact;
        await using (var upsert = unitOfWork.Command(
            """
            INSERT INTO marketplace.business_stats_daily (organization_id, day, page_views, contact_starts)
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (organization_id, day) DO UPDATE
            SET page_views = marketplace.business_stats_daily.page_views + excluded.page_views,
                contact_starts = marketplace.business_stats_daily.contact_starts + excluded.contact_starts
            """,
            business.Id, IsraelCalendar.Today(time.GetUtcNow()), contact ? 0 : 1, contact ? 1 : 0))
        {
            await upsert.ExecuteNonQueryAsync(cancellationToken);
        }

        await unitOfWork.CommitAsync(cancellationToken);
    }
}
