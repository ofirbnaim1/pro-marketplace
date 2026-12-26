using System.Buffers.Text;
using System.Globalization;
using System.Text;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;

namespace ProMarket.Platform.Modules.Marketplace.Application;

/// <summary>What a customer searches by: optional trade and city slugs, optional free text, an optional minimum rating.</summary>
public sealed record DirectoryQuery(string? Trade, string? City, string? Text, decimal? MinRating, string? Cursor, int Limit, string? Sort = null);

/// <summary>
/// One business in the directory as anyone sees it (docs/54). Public fields only: the organization's id is here to
/// sign the cover picture's URL and never leaves the API.
/// </summary>
public sealed record DirectoryEntryView(
    Guid OrganizationId,
    string Slug,
    string DisplayName,
    string? Summary,
    Guid? CoverMediaId,
    decimal? RatingAverage,
    int RatingCount,
    int? YearsInBusiness,
    bool Verified,
    int? PriceFromIls,
    int? ResponseMinutes,
    IReadOnlyList<TradeView> Trades,
    IReadOnlyList<CityView> Cities);

/// <summary>A page of results, the trade and city it was for, and the cursor of the next page (null on the last).</summary>
public sealed record DirectoryPageView(
    TradeView? Trade,
    CityView? City,
    IReadOnlyList<DirectoryEntryView> Items,
    string? NextCursor);

/// <summary>A page of listed businesses' slugs in slug order, for the sitemap; the next page's cursor or null.</summary>
public sealed record DirectorySlugPageView(IReadOnlyList<string> Slugs, string? NextCursor);

/// <summary>How many businesses serve one trade in one city, for the home page and the landing pages.</summary>
public sealed record DirectoryCountView(string Trade, string City, int Businesses);

/// <summary>
/// The directory (docs/54 section 3, task M-3): the read model searched by trade, city and free text, ordered by
/// ranking v1 with keyset paging on (rank_score desc, slug). Read as the platform role, the only cross-tenant read;
/// public is checked again at read time (organization active, approved, listed, live subscription) so a row that went
/// stale between a change and the daily rebuild is never served.
/// </summary>
public interface IPublicDirectory
{
    /// <summary>A page of results. Throws not found for an unknown trade or city slug, validation for a bad cursor.</summary>
    Task<DirectoryPageView> SearchAsync(DirectoryQuery query, CancellationToken cancellationToken);

    /// <summary>Every trade and city pair with at least one business.</summary>
    Task<IReadOnlyList<DirectoryCountView>> CountsAsync(CancellationToken cancellationToken);

    /// <summary>
    /// Every listed business's slug, a page at a time in slug order (keyset on the slug, the cursor is the last slug
    /// base64url): the sitemap's list without the cards' fields (PERF-1). Throws validation for a bad cursor or limit.
    /// </summary>
    Task<DirectorySlugPageView> SlugsAsync(string? cursor, int limit, CancellationToken cancellationToken);
}

public sealed class PublicDirectory(IDataSourceProvider dataSources, IMarketplaceReferenceData reference) : IPublicDirectory
{
    public const int DefaultLimit = 20;
    public const int MaxLimit = 50;
    public const int MaxTextLength = 60;
    public const int MaxSlugLimit = 1000;

    /// <summary>The live test, the same as the public business page's (M-2).</summary>
    private const string Live =
        """
        JOIN organizations.organizations o ON o.id = e.organization_id AND o.status = 'active'
        JOIN marketplace.businesses b ON b.organization_id = e.organization_id AND b.listed AND b.verification_status = 'approved'
        WHERE EXISTS (SELECT 1 FROM billing.subscriptions s
                      WHERE s.organization_id = e.organization_id AND s.state IN ('trialing', 'active', 'past_due', 'grace'))
        """;

    /// <summary>The sorts a customer can pick; each is one numeric key, descending, with the slug as the tie-break (keyset paging).</summary>
    public static readonly IReadOnlyList<string> Sorts = ["recommended", "rating", "reviews", "reply"];

    /// <summary>
    /// The sort key of one sort. Fixed strings only (never user text): rating is the average, then the review count;
    /// reply is the negated median minutes, so the fastest is highest and a business without data comes last.
    /// </summary>
    private static string KeyOf(string sort) => sort switch
    {
        "rating" => "(coalesce(e.rating_avg, 0) * 100000 + least(e.rating_count, 99999))",
        "reviews" => "e.rating_count::numeric",
        "reply" => "(-coalesce(e.response_minutes_p50, 100000000)::numeric)",
        _ => "e.rank_score",
    };

    private static string SearchSqlFor(string sort)
    {
        var key = KeyOf(sort);
        return $"""
        SELECT e.organization_id, e.slug, e.display_name, e.summary, e.cover_media_id, e.rating_avg, e.rating_count,
               e.years_in_business, e.verified, e.price_from_ils, e.response_minutes_p50, {key} AS sort_key
        FROM marketplace.directory_entries e
        {Live}
          AND EXISTS (SELECT 1 FROM marketplace.directory_trade_city tc
                      WHERE tc.organization_id = e.organization_id
                        AND ($1::uuid IS NULL OR tc.trade_id = $1)
                        AND ($2::uuid IS NULL OR tc.city_id = $2))
          AND ($3::text IS NULL OR e.display_name ILIKE $3 ESCAPE '\' OR e.summary ILIKE $3 ESCAPE '\')
          AND ($4::numeric IS NULL OR e.rating_avg >= $4)
          AND ($5::numeric IS NULL OR {key} < $5 OR ({key} = $5 AND e.slug > $6::text))
        ORDER BY {key} DESC, e.slug
        LIMIT $7
        """;
    }

    private static readonly Dictionary<string, string> SearchSqlBySort = Sorts.ToDictionary(sort => sort, SearchSqlFor);

    /// <summary>
    /// Counts by id first, then names the pairs (PERF-1, docs/perf/load-test-2026-12.md): the live test runs once per
    /// membership row as three semi-joins, and the text columns join only the few grouped rows. A pairs row always has
    /// its entry (on delete cascade), so the entry itself is not joined. 88 ms before, 56 ms after on 20,000 businesses.
    /// </summary>
    private const string CountsSql =
        """
        WITH pairs AS (
            SELECT tc.trade_id, tc.city_id, count(*)::int AS businesses
            FROM marketplace.directory_trade_city tc
            WHERE EXISTS (SELECT 1 FROM organizations.organizations o WHERE o.id = tc.organization_id AND o.status = 'active')
              AND EXISTS (SELECT 1 FROM marketplace.businesses b
                          WHERE b.organization_id = tc.organization_id AND b.listed AND b.verification_status = 'approved')
              AND EXISTS (SELECT 1 FROM billing.subscriptions s
                          WHERE s.organization_id = tc.organization_id AND s.state IN ('trialing', 'active', 'past_due', 'grace'))
            GROUP BY tc.trade_id, tc.city_id)
        SELECT t.slug, c.slug, p.businesses
        FROM pairs p
        JOIN marketplace.trades t ON t.id = p.trade_id AND t.active
        JOIN marketplace.cities c ON c.id = p.city_id AND c.active
        ORDER BY t.position, c.position
        """;

    /// <summary>The live entries' slugs after $1 (null: from the start), in slug order, at most $2; the slug's unique index serves it.</summary>
    private const string SlugsSql =
        $"""
        SELECT e.slug
        FROM marketplace.directory_entries e
        {Live}
          AND ($1::text IS NULL OR e.slug > $1)
        ORDER BY e.slug
        LIMIT $2
        """;

    public async Task<DirectoryPageView> SearchAsync(DirectoryQuery query, CancellationToken cancellationToken)
    {
        var trade = await ResolveAsync(query.Trade, reference.TradesAsync, t => t.Slug, "trade.not_found", "There is no such trade.", cancellationToken);
        var city = await ResolveAsync(query.City, reference.CitiesAsync, c => c.Slug, "city.not_found", "There is no such city.", cancellationToken);
        var limit = query.Limit is < 1 or > MaxLimit
            ? throw new DomainRuleViolationException(ViolationKind.Validation, "directory.limit_invalid", $"limit is 1 to {MaxLimit}.", "limit")
            : query.Limit;
        if (query.MinRating is { } min && (min < 1 || min > 5))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "directory.min_rating_invalid", "minRating is 1 to 5.", "minRating");
        }

        var sort = string.IsNullOrEmpty(query.Sort) ? "recommended" : query.Sort;
        if (!SearchSqlBySort.TryGetValue(sort, out var searchSql))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "directory.sort_invalid", $"sort is one of {string.Join(", ", Sorts)}.", "sort");
        }

        var text = Pattern(query.Text);
        (decimal Score, string Slug)? after = query.Cursor is null ? null : DirectoryCursor.Decode(query.Cursor);

        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        var rows = new List<(DirectoryEntryView Entry, decimal Score)>();
        await using (var search = unitOfWork.Command(searchSql, trade?.Id, city?.Id, text, query.MinRating, after?.Score, after?.Slug, limit + 1))
        await using (var reader = await search.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                rows.Add((new DirectoryEntryView(
                    reader.GetGuid(0),
                    reader.GetString(1),
                    reader.GetString(2),
                    reader.IsDBNull(3) ? null : reader.GetString(3),
                    reader.IsDBNull(4) ? null : reader.GetGuid(4),
                    reader.IsDBNull(5) ? null : reader.GetDecimal(5),
                    reader.GetInt32(6),
                    reader.IsDBNull(7) ? null : reader.GetInt32(7),
                    reader.GetBoolean(8),
                    reader.IsDBNull(9) ? null : reader.GetInt32(9),
                    reader.IsDBNull(10) ? null : reader.GetInt32(10),
                    [],
                    []), reader.GetDecimal(11)));
            }
        }

        var more = rows.Count > limit;
        var page = rows.Take(limit).ToList();
        var ids = page.Select(r => r.Entry.OrganizationId).ToArray();
        var trades = new Dictionary<Guid, List<TradeView>>();
        var cities = new Dictionary<Guid, List<CityView>>();
        if (ids.Length > 0)
        {
            await using (var tradeRead = unitOfWork.Command(
                """
                SELECT DISTINCT tc.organization_id, t.id, t.slug, t.name_he, t.licensed, t.position
                FROM marketplace.directory_trade_city tc JOIN marketplace.trades t ON t.id = tc.trade_id
                WHERE tc.organization_id = ANY($1::uuid[]) ORDER BY t.position, t.slug
                """,
                ids))
            await using (var reader = await tradeRead.ExecuteReaderAsync(cancellationToken))
            {
                while (await reader.ReadAsync(cancellationToken))
                {
                    Add(trades, reader.GetGuid(0), new TradeView(reader.GetGuid(1), reader.GetString(2), reader.GetString(3), reader.GetBoolean(4)));
                }
            }

            await using (var cityRead = unitOfWork.Command(
                """
                SELECT DISTINCT tc.organization_id, c.id, c.slug, c.name_he, c.area_slug, c.position
                FROM marketplace.directory_trade_city tc JOIN marketplace.cities c ON c.id = tc.city_id
                WHERE tc.organization_id = ANY($1::uuid[]) ORDER BY c.position, c.slug
                """,
                ids))
            await using (var reader = await cityRead.ExecuteReaderAsync(cancellationToken))
            {
                while (await reader.ReadAsync(cancellationToken))
                {
                    Add(cities, reader.GetGuid(0), new CityView(reader.GetGuid(1), reader.GetString(2), reader.GetString(3), reader.GetString(4)));
                }
            }
        }

        var items = page
            .Select(r => r.Entry with
            {
                Trades = trades.GetValueOrDefault(r.Entry.OrganizationId) ?? [],
                Cities = cities.GetValueOrDefault(r.Entry.OrganizationId) ?? []
            })
            .ToList();
        var next = more ? DirectoryCursor.Encode(page[^1].Score, page[^1].Entry.Slug) : null;
        return new DirectoryPageView(trade, city, items, next);
    }

    public async Task<DirectorySlugPageView> SlugsAsync(string? cursor, int limit, CancellationToken cancellationToken)
    {
        if (limit is < 1 or > MaxSlugLimit)
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "directory.limit_invalid", $"limit is 1 to {MaxSlugLimit}.", "limit");
        }

        var after = cursor is null ? null : DirectoryCursor.DecodeSlug(cursor);
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        await using var read = unitOfWork.Command(SlugsSql, after, limit + 1);
        await using var reader = await read.ExecuteReaderAsync(cancellationToken);
        var slugs = new List<string>();
        while (await reader.ReadAsync(cancellationToken))
        {
            slugs.Add(reader.GetString(0));
        }

        var more = slugs.Count > limit;
        var page = slugs.Take(limit).ToList();
        return new DirectorySlugPageView(page, more ? DirectoryCursor.EncodeSlug(page[^1]) : null);
    }

    public async Task<IReadOnlyList<DirectoryCountView>> CountsAsync(CancellationToken cancellationToken)
    {
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        await using var read = unitOfWork.Command(CountsSql);
        await using var reader = await read.ExecuteReaderAsync(cancellationToken);
        var counts = new List<DirectoryCountView>();
        while (await reader.ReadAsync(cancellationToken))
        {
            counts.Add(new DirectoryCountView(reader.GetString(0), reader.GetString(1), reader.GetInt32(2)));
        }

        return counts;
    }

    /// <summary>The free text as an ILIKE pattern that matches it anywhere, its own wildcards escaped; null when blank.</summary>
    public static string? Pattern(string? text)
    {
        var trimmed = text?.Trim();
        if (string.IsNullOrEmpty(trimmed))
        {
            return null;
        }

        if (trimmed.Length > MaxTextLength)
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "directory.text_too_long", $"Search text is up to {MaxTextLength} characters.", "q");
        }

        var escaped = trimmed.Replace(@"\", @"\\", StringComparison.Ordinal)
            .Replace("%", @"\%", StringComparison.Ordinal)
            .Replace("_", @"\_", StringComparison.Ordinal);
        return $"%{escaped}%";
    }

    private static async Task<T?> ResolveAsync<T>(
        string? slug,
        Func<CancellationToken, Task<IReadOnlyList<T>>> list,
        Func<T, string> slugOf,
        string code,
        string message,
        CancellationToken cancellationToken)
        where T : class
    {
        if (string.IsNullOrWhiteSpace(slug))
        {
            return null;
        }

        return (await list(cancellationToken)).FirstOrDefault(item => string.Equals(slugOf(item), slug, StringComparison.Ordinal))
            ?? throw new DomainRuleViolationException(ViolationKind.NotFound, code, message);
    }

    private static void Add<T>(Dictionary<Guid, List<T>> map, Guid key, T value)
    {
        if (!map.TryGetValue(key, out var list))
        {
            map[key] = list = [];
        }

        list.Add(value);
    }
}

/// <summary>
/// The opaque keyset cursor: the last row's rank score and slug, base64url. Both are public, so the cursor reveals
/// nothing the page did not show; it carries no organization id.
/// </summary>
public static class DirectoryCursor
{
    public static string Encode(decimal score, string slug) =>
        Base64Url.EncodeToString(Encoding.UTF8.GetBytes($"{score.ToString(CultureInfo.InvariantCulture)}|{slug}"));

    public static (decimal Score, string Slug) Decode(string cursor)
    {
        try
        {
            var text = Encoding.UTF8.GetString(Base64Url.DecodeFromChars(cursor));
            var bar = text.IndexOf('|', StringComparison.Ordinal);
            if (bar > 0 && decimal.TryParse(text.AsSpan(0, bar), NumberStyles.Number, CultureInfo.InvariantCulture, out var score) && bar < text.Length - 1)
            {
                return (score, text[(bar + 1)..]);
            }
        }
        catch (FormatException)
        {
            // Not base64url: the same answer as any other malformed cursor, below.
        }

        throw new DomainRuleViolationException(ViolationKind.Validation, "directory.cursor_invalid", "The cursor is not valid. Start from the first page.", "cursor");
    }

    /// <summary>The slug list's cursor: the last slug, base64url (public, like the slug itself).</summary>
    public static string EncodeSlug(string slug) => Base64Url.EncodeToString(Encoding.UTF8.GetBytes(slug));

    public static string DecodeSlug(string cursor)
    {
        try
        {
            var text = Encoding.UTF8.GetString(Base64Url.DecodeFromChars(cursor));
            if (text.Length is > 0 and <= 64)
            {
                return text;
            }
        }
        catch (FormatException)
        {
            // Not base64url: the same answer as any other malformed cursor, below.
        }

        throw new DomainRuleViolationException(ViolationKind.Validation, "directory.cursor_invalid", "The cursor is not valid. Start from the first page.", "cursor");
    }
}
