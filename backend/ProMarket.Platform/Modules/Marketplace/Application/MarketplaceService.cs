using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Marketplace.Domain;

namespace ProMarket.Platform.Modules.Marketplace.Application;

public sealed record PriceLineView(Guid Id, string Label, int? PriceFromIls, int? PriceToIls);

/// <summary>
/// The business page as its owner edits it (docs/52 sections 2 and 3). <see cref="Listed"/> and
/// <see cref="ListingMissing"/> are rule R-1 evaluated now; the same value is stored on every write.
/// </summary>
public sealed record BusinessPageView(
    string Slug,
    string DisplayName,
    string? About,
    int? YearsInBusiness,
    string VerificationStatus,
    bool Listed,
    IReadOnlyList<string> ListingMissing,
    IReadOnlyList<TradeView> Trades,
    IReadOnlyList<CityView> Cities,
    IReadOnlyList<PriceLineView> PriceLines,
    int PictureCount,
    long Version);

/// <summary>The page fields a `PUT /business/page` replaces.</summary>
public sealed record BusinessPageChanges(string? About, int? YearsInBusiness, IReadOnlyList<PriceLineInput>? PriceLines);

/// <summary>
/// The owner's business page, trades and service cities (docs/52, task M-1). The tenant is the caller's resolved
/// membership (TenantRouteFilter), never a value from the request body. Every write needs `marketplace.page.edit`
/// (checked by the API and again here), recomputes the listing (R-1) and writes an audit entry with field names and
/// reference ids only.
/// </summary>
public interface IMarketplaceService
{
    Task<BusinessPageView> GetPageAsync(TenantContext tenant, CancellationToken cancellationToken);

    Task<BusinessPageView> UpdatePageAsync(TenantContext tenant, BusinessPageChanges changes, long? expectedVersion, CancellationToken cancellationToken);

    Task<BusinessPageView> SetTradesAsync(TenantContext tenant, IReadOnlyList<Guid>? tradeIds, CancellationToken cancellationToken);

    Task<BusinessPageView> SetCitiesAsync(TenantContext tenant, IReadOnlyList<Guid>? cityIds, CancellationToken cancellationToken);
}

public sealed class MarketplaceService(IDataSourceProvider dataSources, TimeProvider clock) : IMarketplaceService
{
    private static readonly Selection Trades = new(
        "SELECT count(*) FROM marketplace.trades WHERE active AND id = ANY($1::uuid[])",
        "SELECT trade_id FROM marketplace.business_trades WHERE organization_id = $1",
        "DELETE FROM marketplace.business_trades WHERE organization_id = $1 AND NOT (trade_id = ANY($2::uuid[]))",
        "INSERT INTO marketplace.business_trades (organization_id, trade_id) SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING",
        "trade.not_found",
        "tradeIds",
        "business.trades.updated");

    private static readonly Selection Cities = new(
        "SELECT count(*) FROM marketplace.cities WHERE active AND id = ANY($1::uuid[])",
        "SELECT city_id FROM marketplace.business_cities WHERE organization_id = $1",
        "DELETE FROM marketplace.business_cities WHERE organization_id = $1 AND NOT (city_id = ANY($2::uuid[]))",
        "INSERT INTO marketplace.business_cities (organization_id, city_id) SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING",
        "city.not_found",
        "cityIds",
        "business.cities.updated");

    public async Task<BusinessPageView> GetPageAsync(TenantContext tenant, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        return await ReadPageAsync(unitOfWork, tenant.OrganizationId, cancellationToken);
    }

    public async Task<BusinessPageView> UpdatePageAsync(TenantContext tenant, BusinessPageChanges changes, long? expectedVersion, CancellationToken cancellationToken)
    {
        RequireEditor(tenant);
        var about = BusinessPageRules.About(changes.About);
        var years = BusinessPageRules.YearsInBusiness(changes.YearsInBusiness);
        var lines = BusinessPageRules.PriceLines(changes.PriceLines);

        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        await EnsureBusinessAsync(unitOfWork, tenant.OrganizationId, cancellationToken);
        var before = await ReadPageAsync(unitOfWork, tenant.OrganizationId, cancellationToken);
        if (expectedVersion is { } expected && expected != before.Version)
        {
            throw new DomainRuleViolationException(ViolationKind.Conflict, "concurrency.conflict", "Someone changed this in the meantime. Reload and try again.");
        }

        var linesChanged = !before.PriceLines.Select(l => new CleanPriceLine(l.Label, l.PriceFromIls, l.PriceToIls)).SequenceEqual(lines);
        var fields = new[]
        {
            (about != before.About, "about"),
            (years != before.YearsInBusiness, "yearsInBusiness"),
            (linesChanged, "priceLines")
        }.Where(f => f.Item1).Select(f => f.Item2).ToList();
        if (fields.Count == 0)
        {
            return before;
        }

        await using (var update = unitOfWork.Command(
            """
            UPDATE marketplace.businesses SET about = $2, years_in_business = $3, updated_at = now(), version = version + 1
            WHERE organization_id = $1
            """,
            tenant.OrganizationId,
            about,
            (short?)years))
        {
            await update.ExecuteNonQueryAsync(cancellationToken);
        }

        if (linesChanged)
        {
            await ReplacePriceLinesAsync(unitOfWork, tenant.OrganizationId, lines, cancellationToken);
        }

        await AuditAsync(unitOfWork, tenant, "business.page.updated", new { fields, priceLines = lines.Count }, cancellationToken);
        var after = await RefreshListingAsync(unitOfWork, tenant, cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return after;
    }

    public Task<BusinessPageView> SetTradesAsync(TenantContext tenant, IReadOnlyList<Guid>? tradeIds, CancellationToken cancellationToken) =>
        SetAsync(tenant, Trades, BusinessPageRules.Ids(tradeIds, BusinessPageRules.MaxTrades, "business.too_many_trades", Trades.Field), cancellationToken);

    public Task<BusinessPageView> SetCitiesAsync(TenantContext tenant, IReadOnlyList<Guid>? cityIds, CancellationToken cancellationToken) =>
        SetAsync(tenant, Cities, BusinessPageRules.Ids(cityIds, BusinessPageRules.MaxCities, "business.too_many_cities", Cities.Field), cancellationToken);

    private async Task<BusinessPageView> SetAsync(TenantContext tenant, Selection selection, IReadOnlyList<Guid> ids, CancellationToken cancellationToken)
    {
        RequireEditor(tenant);
        var wanted = ids.ToArray();
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        await using (var known = unitOfWork.Command(selection.CountKnownSql, wanted))
        {
            if ((long)(await known.ExecuteScalarAsync(cancellationToken))! != wanted.Length)
            {
                throw new DomainRuleViolationException(ViolationKind.Validation, selection.NotFoundCode, "Choose from the list.", selection.Field);
            }
        }

        await EnsureBusinessAsync(unitOfWork, tenant.OrganizationId, cancellationToken);
        var before = await ReadPageAsync(unitOfWork, tenant.OrganizationId, cancellationToken);
        var current = new HashSet<Guid>();
        await using (var read = unitOfWork.Command(selection.ReadSql, tenant.OrganizationId))
        await using (var reader = await read.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                current.Add(reader.GetGuid(0));
            }
        }

        if (current.SetEquals(wanted))
        {
            return before;
        }

        await using (var delete = unitOfWork.Command(
            selection.DeleteOthersSql,
            tenant.OrganizationId,
            wanted))
        {
            await delete.ExecuteNonQueryAsync(cancellationToken);
        }

        await using (var insert = unitOfWork.Command(
            selection.InsertSql,
            tenant.OrganizationId,
            wanted))
        {
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }

        await using (var touch = unitOfWork.Command("UPDATE marketplace.businesses SET updated_at = now() WHERE organization_id = $1", tenant.OrganizationId))
        {
            await touch.ExecuteNonQueryAsync(cancellationToken);
        }

        await AuditAsync(unitOfWork, tenant, selection.AuditAction, new Dictionary<string, object> { [selection.Field] = wanted }, cancellationToken);
        var after = await RefreshListingAsync(unitOfWork, tenant, cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return after;
    }

    /// <summary>
    /// Stores rule R-1's result when it differs from the stored flag, with an audit entry naming what is missing, and
    /// brings the business's directory row (docs/54, M-3) in line in the same transaction.
    /// </summary>
    private async Task<BusinessPageView> RefreshListingAsync(UnitOfWork unitOfWork, TenantContext tenant, CancellationToken cancellationToken) =>
        (await StoreListingAsync(unitOfWork, tenant.OrganizationId, "user", tenant.UserAccountId, tenant.CorrelationId, clock.GetUtcNow(), cancellationToken)).Page;

    /// <summary>
    /// Rule R-1 evaluated now and stored on the business, and its directory row refreshed, inside the caller's
    /// transaction, by either role: the owner's page edits (app role) and subscription changes from billing, webhooks
    /// and the daily job (platform role, docs/53 section 3). A change of the flag writes `business.listing.changed`.
    /// </summary>
    public static async Task<(BusinessPageView Page, bool Changed)> StoreListingAsync(
        UnitOfWork unitOfWork, Guid organizationId, string actorType, Guid? actorId, string correlationId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        var page = await ReadPageAsync(unitOfWork, organizationId, cancellationToken);
        int changed;
        await using (var store = unitOfWork.Command(
            "UPDATE marketplace.businesses SET listed = $2 WHERE organization_id = $1 AND listed <> $2",
            organizationId,
            page.Listed))
        {
            changed = await store.ExecuteNonQueryAsync(cancellationToken);
        }

        if (changed > 0)
        {
            await AuditWriter.WriteAsync(
                unitOfWork,
                new AuditEvent(organizationId, actorType, actorId, "business.listing.changed", "business", organizationId, correlationId, new { listed = page.Listed, missing = page.ListingMissing }),
                cancellationToken);
        }

        await DirectoryIndex.RefreshAsync(unitOfWork, organizationId, now, cancellationToken);
        return (page, changed > 0);
    }

    private static async Task ReplacePriceLinesAsync(UnitOfWork unitOfWork, Guid organizationId, IReadOnlyList<CleanPriceLine> lines, CancellationToken cancellationToken)
    {
        await using (var delete = unitOfWork.Command("DELETE FROM marketplace.price_lines WHERE organization_id = $1", organizationId))
        {
            await delete.ExecuteNonQueryAsync(cancellationToken);
        }

        for (var i = 0; i < lines.Count; i++)
        {
            await using var insert = unitOfWork.Command(
                """
                INSERT INTO marketplace.price_lines (organization_id, id, label, price_from_ils, price_to_ils, position)
                VALUES ($1, $2, $3, $4, $5, $6)
                """,
                organizationId,
                Guid.CreateVersion7(),
                lines[i].Label,
                lines[i].PriceFromIls,
                lines[i].PriceToIls,
                (short)i);
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }
    }

    /// <summary>The business row exists from the first write on, and is locked for the rest of the transaction.</summary>
    private static async Task EnsureBusinessAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken)
    {
        await using (var insert = unitOfWork.Command(
            "INSERT INTO marketplace.businesses (organization_id, created_at, updated_at) VALUES ($1, now(), now()) ON CONFLICT (organization_id) DO NOTHING",
            organizationId))
        {
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }

        await using var lockRow = unitOfWork.Command("SELECT 1 FROM marketplace.businesses WHERE organization_id = $1 FOR UPDATE", organizationId);
        await lockRow.ExecuteNonQueryAsync(cancellationToken);
    }

    public static async Task<BusinessPageView> ReadPageAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken)
    {
        string slug;
        string displayName;
        string? about = null;
        int? years = null;
        var verification = "pending";
        long version = 0;
        string? subscription;
        int pictures;
        await using (var command = unitOfWork.Command(
            """
            SELECT o.slug, o.display_name, b.about, b.years_in_business, b.verification_status, b.version,
                   (SELECT s.state FROM billing.subscriptions s WHERE s.organization_id = o.id AND s.state <> 'canceled'),
                   (SELECT count(*) FROM marketplace.business_pictures p WHERE p.organization_id = o.id)::int
            FROM organizations.organizations o
            LEFT JOIN marketplace.businesses b ON b.organization_id = o.id
            WHERE o.id = $1
            """,
            organizationId))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            if (!await reader.ReadAsync(cancellationToken))
            {
                throw new DomainRuleViolationException(ViolationKind.NotFound, "organization.not_found", "Business not found.");
            }

            slug = reader.GetString(0);
            displayName = reader.GetString(1);
            if (!reader.IsDBNull(4))
            {
                about = reader.IsDBNull(2) ? null : reader.GetString(2);
                years = reader.IsDBNull(3) ? null : reader.GetInt16(3);
                verification = reader.GetString(4);
                version = reader.GetInt64(5);
            }

            subscription = reader.IsDBNull(6) ? null : reader.GetString(6);
            pictures = reader.GetInt32(7);
        }

        var trades = await ListAsync(
            unitOfWork,
            "SELECT t.id, t.slug, t.name_he, t.licensed FROM marketplace.business_trades bt JOIN marketplace.trades t ON t.id = bt.trade_id WHERE bt.organization_id = $1 ORDER BY t.position, t.slug",
            organizationId,
            reader => new TradeView(reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.GetBoolean(3)),
            cancellationToken);
        var cities = await ListAsync(
            unitOfWork,
            "SELECT c.id, c.slug, c.name_he, c.area_slug FROM marketplace.business_cities bc JOIN marketplace.cities c ON c.id = bc.city_id WHERE bc.organization_id = $1 ORDER BY c.position, c.slug",
            organizationId,
            reader => new CityView(reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.GetString(3)),
            cancellationToken);
        var lines = await ListAsync(
            unitOfWork,
            "SELECT id, label, price_from_ils, price_to_ils FROM marketplace.price_lines WHERE organization_id = $1 ORDER BY position",
            organizationId,
            reader => new PriceLineView(reader.GetGuid(0), reader.GetString(1), reader.IsDBNull(2) ? null : reader.GetInt32(2), reader.IsDBNull(3) ? null : reader.GetInt32(3)),
            cancellationToken);

        var listing = ListingRule.Evaluate(new ListingFacts(verification, subscription, displayName, trades.Count, cities.Count, pictures));
        return new BusinessPageView(slug, displayName, about, years, verification, listing.Listed, listing.Missing, trades, cities, lines, pictures, version);
    }

    private static async Task<List<T>> ListAsync<T>(UnitOfWork unitOfWork, string sql, Guid organizationId, Func<Npgsql.NpgsqlDataReader, T> map, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(sql, organizationId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var items = new List<T>();
        while (await reader.ReadAsync(cancellationToken))
        {
            items.Add(map(reader));
        }

        return items;
    }

    private static void RequireEditor(TenantContext tenant)
    {
        if (!tenant.Has(Permissions.MarketplacePageEdit))
        {
            throw new DomainRuleViolationException(ViolationKind.Forbidden, "permission.denied", "Only the owner edits the business page.");
        }
    }

    private static Task AuditAsync(UnitOfWork unitOfWork, TenantContext tenant, string action, object data, CancellationToken cancellationToken) =>
        AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(tenant.OrganizationId, "user", tenant.UserAccountId, action, "business", tenant.OrganizationId, tenant.CorrelationId, data),
            cancellationToken);

    private Task<UnitOfWork> BeginAsync(TenantContext tenant, CancellationToken cancellationToken) =>
        UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, tenant.UserAccountId, tenant.OrganizationId, cancellationToken);

    /// <summary>A business's set of trades or cities: the statements on its link table and the reference table it points at.</summary>
    private sealed record Selection(
        string CountKnownSql,
        string ReadSql,
        string DeleteOthersSql,
        string InsertSql,
        string NotFoundCode,
        string Field,
        string AuditAction);
}
