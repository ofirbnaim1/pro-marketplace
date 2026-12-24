using ProMarket.Platform.BuildingBlocks.Persistence;

namespace ProMarket.Platform.Modules.Marketplace.Application;

/// <summary>A trade customers search by (docs/52 section 2): the slug is for URLs, the name is Hebrew.</summary>
public sealed record TradeView(Guid Id, string Slug, string Name, bool Licensed);

/// <summary>A city a business serves, in its area.</summary>
public sealed record CityView(Guid Id, string Slug, string Name, string Area);

/// <summary>
/// The active trades and cities, for anyone (`GET /api/v1/public/trades` and `/cities`) and for the business page.
/// Global reference data, read as the platform role since no tenant is known; it changes only with a migration, so
/// each Lambda instance keeps it for <see cref="CacheFor"/>.
/// </summary>
public interface IMarketplaceReferenceData
{
    Task<IReadOnlyList<TradeView>> TradesAsync(CancellationToken cancellationToken);

    Task<IReadOnlyList<CityView>> CitiesAsync(CancellationToken cancellationToken);
}

public sealed class MarketplaceReferenceData(IDataSourceProvider dataSources, TimeProvider clock) : IMarketplaceReferenceData
{
    public static readonly TimeSpan CacheFor = TimeSpan.FromMinutes(10);

    private Cached<TradeView>? trades;
    private Cached<CityView>? cities;

    public async Task<IReadOnlyList<TradeView>> TradesAsync(CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        if (trades is { } hit && hit.Until > now)
        {
            return hit.Items;
        }

        var items = await ReadAsync(
            "SELECT id, slug, name_he, licensed FROM marketplace.trades WHERE active ORDER BY position, slug",
            reader => new TradeView(reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.GetBoolean(3)),
            cancellationToken);
        trades = new Cached<TradeView>(items, now + CacheFor);
        return items;
    }

    public async Task<IReadOnlyList<CityView>> CitiesAsync(CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        if (cities is { } hit && hit.Until > now)
        {
            return hit.Items;
        }

        var items = await ReadAsync(
            "SELECT id, slug, name_he, area_slug FROM marketplace.cities WHERE active ORDER BY position, slug",
            reader => new CityView(reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.GetString(3)),
            cancellationToken);
        cities = new Cached<CityView>(items, now + CacheFor);
        return items;
    }

    private async Task<List<T>> ReadAsync<T>(string sql, Func<Npgsql.NpgsqlDataReader, T> map, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        await using var command = unitOfWork.Command(sql);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var items = new List<T>();
        while (await reader.ReadAsync(cancellationToken))
        {
            items.Add(map(reader));
        }

        return items;
    }

    private sealed record Cached<T>(IReadOnlyList<T> Items, DateTimeOffset Until);
}
