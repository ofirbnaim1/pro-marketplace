using ProMarket.Platform.BuildingBlocks.Persistence;

namespace ProMarket.Platform.Modules.Marketplace.Application;

/// <summary>
/// What the rest of the marketplace asks about a business's licences (task TRUST-1, docs/55 section 10): whether every
/// licensed trade has an approved licence in force today (Israel date), and the public badge label for the directory
/// row and the business page. "In force" is the stored `approved` status and an expiry date not yet past, so a licence
/// stops counting on its last day even before the daily run marks it `expired`.
/// </summary>
public static class BusinessLicences
{
    /// <summary>Today in Israel, as SQL: the day a licence's `expires_on` is compared with.</summary>
    internal const string Today = "(now() AT TIME ZONE 'Asia/Jerusalem')::date";

    public static async Task<bool> AnyTradeWithoutValidLicenceAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            $"""
            SELECT EXISTS (
                SELECT 1 FROM marketplace.business_trades bt
                JOIN marketplace.trades t ON t.id = bt.trade_id AND t.licensed
                WHERE bt.organization_id = $1
                  AND NOT EXISTS (
                      SELECT 1 FROM marketplace.business_licences l
                      WHERE l.organization_id = bt.organization_id AND l.trade_id = bt.trade_id
                        AND l.status = 'approved' AND l.expires_on >= {Today}))
            """,
            organizationId);
        return (bool)(await command.ExecuteScalarAsync(cancellationToken))!;
    }

    /// <summary>The approved licences in force, for the badge: trade slug and the licence type, in the trades' order.</summary>
    public static async Task<IReadOnlyList<LicenceBadge>> BadgesAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            $"""
            SELECT t.slug, t.licence_label_he, l.licence_type, l.expires_on
            FROM marketplace.business_licences l
            JOIN marketplace.trades t ON t.id = l.trade_id
            WHERE l.organization_id = $1 AND l.status = 'approved' AND l.expires_on >= {Today}
            ORDER BY t.position, t.slug
            """,
            organizationId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var badges = new List<LicenceBadge>();
        while (await reader.ReadAsync(cancellationToken))
        {
            badges.Add(new LicenceBadge(reader.GetString(0), reader.IsDBNull(1) ? null : reader.GetString(1), reader.GetString(2), DateOnly.FromDateTime(reader.GetDateTime(3))));
        }

        return badges;
    }

    /// <summary>Stores the directory row's licence label (null when the business has none in force).</summary>
    public static async Task StoreDirectoryLabelAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken)
    {
        var badges = await BadgesAsync(unitOfWork, organizationId, cancellationToken);
        var label = badges.Count == 0 ? null : string.Join(" · ", badges.Select(b => b.LicenceType).Distinct());
        await using var update = unitOfWork.Command(
            "UPDATE marketplace.directory_entries SET licence_label = $2 WHERE organization_id = $1 AND licence_label IS DISTINCT FROM $2",
            organizationId,
            label);
        await update.ExecuteNonQueryAsync(cancellationToken);
    }
}

/// <summary>One licence in force: the trade, the licence's wording, its type and when it ends.</summary>
public sealed record LicenceBadge(string TradeSlug, string? LicenceLabel, string LicenceType, DateOnly ExpiresOn);
