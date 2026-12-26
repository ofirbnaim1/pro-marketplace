using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Marketplace.Domain;

namespace ProMarket.Platform.Modules.Marketplace.Application;

/// <summary>
/// Writes the directory read model (docs/54 section 2, task M-3): one business's row from its current state, or the
/// whole model again. A business has a row only while it is public: rule R-1 as stored (`listed`), the organization
/// active, the business approved and its subscription live, the same test as the public page (M-2). The row holds
/// public fields only.
///
/// <see cref="RefreshAsync"/> runs inside the caller's transaction, so a page edit and its directory row commit
/// together: as the app role inside the business's own tenant (row-level security limits it to that business), or as
/// the platform role in the rebuild. The rating comes from `marketplace.business_ratings` (published reviews, M-8) and
/// the reply time is the median minutes to the first reply over the last 90 days of inquiries (M-5); reviews being
/// published or hidden, a first reply and an operator's verification decision call this so the row follows at once.
/// </summary>
public static class DirectoryIndex
{
    public const int SummaryLength = 160;

    /// <summary>Public now: the same conditions <see cref="PublicBusinessPages"/> checks at read time.</summary>
    private const string FactsSql =
        """
        SELECT o.slug, o.display_name, b.about, b.years_in_business, b.created_at,
               (o.status = 'active' AND b.listed AND b.verification_status = 'approved'
                AND EXISTS (SELECT 1 FROM billing.subscriptions s
                            WHERE s.organization_id = o.id AND s.state IN ('trialing', 'active', 'past_due', 'grace'))) AS public,
               (SELECT p.media_id FROM marketplace.business_pictures p
                JOIN media.media_objects m ON m.organization_id = p.organization_id AND m.id = p.media_id
                WHERE p.organization_id = o.id AND m.status = 'ready'
                ORDER BY p.position, p.media_id LIMIT 1),
               (SELECT count(*) FROM marketplace.business_pictures p
                JOIN media.media_objects m ON m.organization_id = p.organization_id AND m.id = p.media_id
                WHERE p.organization_id = o.id AND m.status = 'ready')::int,
               (SELECT count(*) FROM marketplace.price_lines l WHERE l.organization_id = o.id)::int,
               (SELECT min(coalesce(l.price_from_ils, l.price_to_ils)) FROM marketplace.price_lines l WHERE l.organization_id = o.id),
               r.score_overall, coalesce(r.review_count, 0),
               (SELECT round(extract(epoch FROM percentile_cont(0.5) WITHIN GROUP (ORDER BY i.first_reply_at - i.created_at)) / 60)::int
                FROM marketplace.inquiries i
                WHERE i.organization_id = o.id AND i.first_reply_at IS NOT NULL AND i.created_at > now() - interval '90 days'),
               e.listed_since, b.emergency_24_7
        FROM organizations.organizations o
        JOIN marketplace.businesses b ON b.organization_id = o.id
        LEFT JOIN marketplace.directory_entries e ON e.organization_id = o.id
        LEFT JOIN marketplace.business_ratings r ON r.organization_id = o.id
        WHERE o.id = $1
        """;

    private const string UpsertSql =
        """
        INSERT INTO marketplace.directory_entries (
            organization_id, slug, display_name, summary, cover_media_id, rating_avg, rating_count, years_in_business,
            verified, price_from_ils, response_minutes_p50, rank_score, listed_since, emergency, updated_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, $9, $10, $11, $12, $13, now())
        ON CONFLICT (organization_id) DO UPDATE SET
            slug = excluded.slug, display_name = excluded.display_name, summary = excluded.summary,
            cover_media_id = excluded.cover_media_id, years_in_business = excluded.years_in_business,
            verified = excluded.verified, price_from_ils = excluded.price_from_ils, rank_score = excluded.rank_score,
            rating_avg = excluded.rating_avg, rating_count = excluded.rating_count,
            response_minutes_p50 = excluded.response_minutes_p50, emergency = excluded.emergency, updated_at = excluded.updated_at
        """;

    /// <summary>
    /// Every trade and city pair the business serves, active ones only. Deleted first and inserted again: the pairs
    /// are few, and the result is the same whether or not a row was there.
    /// </summary>
    private const string PairsSql =
        """
        INSERT INTO marketplace.directory_trade_city (organization_id, trade_id, city_id)
        SELECT $1, bt.trade_id, bc.city_id
        FROM marketplace.business_trades bt
        JOIN marketplace.trades t ON t.id = bt.trade_id AND t.active
        JOIN marketplace.business_cities bc ON bc.organization_id = bt.organization_id
        JOIN marketplace.cities c ON c.id = bc.city_id AND c.active
        WHERE bt.organization_id = $1
        """;

    /// <summary>Brings one business's row in line with its state; true when it is in the directory afterwards.</summary>
    public static async Task<bool> RefreshAsync(UnitOfWork unitOfWork, Guid organizationId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        Facts? facts = null;
        await using (var read = unitOfWork.Command(FactsSql, organizationId))
        await using (var reader = await read.ExecuteReaderAsync(cancellationToken))
        {
            if (await reader.ReadAsync(cancellationToken))
            {
                facts = new Facts(
                    reader.GetString(0),
                    reader.GetString(1),
                    reader.IsDBNull(2) ? null : reader.GetString(2),
                    reader.IsDBNull(3) ? null : reader.GetInt16(3),
                    reader.GetFieldValue<DateTimeOffset>(4),
                    reader.GetBoolean(5),
                    reader.IsDBNull(6) ? null : reader.GetGuid(6),
                    reader.GetInt32(7),
                    reader.GetInt32(8),
                    reader.IsDBNull(9) ? null : reader.GetInt32(9),
                    reader.IsDBNull(10) ? null : reader.GetDecimal(10),
                    reader.IsDBNull(11) ? 0 : reader.GetInt32(11),
                    reader.IsDBNull(12) ? null : reader.GetInt32(12),
                    reader.IsDBNull(13) ? null : reader.GetFieldValue<DateTimeOffset>(13),
                    reader.GetBoolean(14));
            }
        }

        if (facts is null || !facts.Public)
        {
            await using var delete = unitOfWork.Command("DELETE FROM marketplace.directory_entries WHERE organization_id = $1", organizationId);
            await delete.ExecuteNonQueryAsync(cancellationToken);
            return false;
        }

        var listedSince = facts.ListedSince ?? now;
        var score = DirectoryRanking.Score(new RankingFacts(
            facts.RatingAverage,
            facts.RatingCount,
            facts.ResponseMinutes,
            facts.About is not null,
            facts.PriceLines,
            facts.Pictures,
            (int)Math.Max(0, (now - listedSince).TotalDays)));

        await using (var upsert = unitOfWork.Command(
            UpsertSql,
            organizationId,
            facts.Slug,
            facts.DisplayName,
            Summary(facts.About),
            facts.CoverMediaId,
            facts.RatingAverage,
            facts.RatingCount,
            facts.YearsInBusiness is { } years ? (int?)years : null,
            facts.PriceFromIls,
            facts.ResponseMinutes,
            score,
            listedSince,
            facts.Emergency))
        {
            await upsert.ExecuteNonQueryAsync(cancellationToken);
        }

        // Task TRUST-1: the card's "מורשה" label follows the licences in force.
        await BusinessLicences.StoreDirectoryLabelAsync(unitOfWork, organizationId, cancellationToken);

        await using (var clear = unitOfWork.Command("DELETE FROM marketplace.directory_trade_city WHERE organization_id = $1", organizationId))
        {
            await clear.ExecuteNonQueryAsync(cancellationToken);
        }

        await using (var pairs = unitOfWork.Command(PairsSql, organizationId))
        {
            await pairs.ExecuteNonQueryAsync(cancellationToken);
        }

        return true;
    }

    /// <summary>
    /// The whole model again, as the platform role: every business and every row there is, so a business that left
    /// (suspended, approval withdrawn, subscription ended) loses its row and a new one gains it. Returns the rows kept.
    /// </summary>
    public static async Task<int> RebuildAsync(IDataSourceProvider dataSources, TimeProvider clock, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        var ids = new List<Guid>();
        await using (var list = unitOfWork.Command(
            "SELECT organization_id FROM marketplace.businesses UNION SELECT organization_id FROM marketplace.directory_entries ORDER BY 1"))
        await using (var reader = await list.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                ids.Add(reader.GetGuid(0));
            }
        }

        var kept = 0;
        var now = clock.GetUtcNow();
        foreach (var id in ids)
        {
            if (await RefreshAsync(unitOfWork, id, now, cancellationToken))
            {
                kept++;
            }
        }

        await unitOfWork.CommitAsync(cancellationToken);
        return kept;
    }

    /// <summary>The about text's start for the card: whitespace folded, cut at a word near <see cref="SummaryLength"/>.</summary>
    public static string? Summary(string? about)
    {
        if (string.IsNullOrWhiteSpace(about))
        {
            return null;
        }

        var folded = string.Join(' ', about.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        if (folded.Length <= SummaryLength)
        {
            return folded;
        }

        var cut = folded.LastIndexOf(' ', SummaryLength - 1);
        return string.Concat(folded.AsSpan(0, cut > SummaryLength / 2 ? cut : SummaryLength - 1), "…");
    }

    private sealed record Facts(
        string Slug,
        string DisplayName,
        string? About,
        short? YearsInBusiness,
        DateTimeOffset CreatedAt,
        bool Public,
        Guid? CoverMediaId,
        int Pictures,
        int PriceLines,
        int? PriceFromIls,
        decimal? RatingAverage,
        int RatingCount,
        int? ResponseMinutes,
        DateTimeOffset? ListedSince,
        bool Emergency);
}
