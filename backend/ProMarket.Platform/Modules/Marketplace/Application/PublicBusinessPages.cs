using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Marketplace.Domain;

namespace ProMarket.Platform.Modules.Marketplace.Application;

/// <summary>A picture of work on the public page: the Media module's object and its caption.</summary>
public sealed record PublicPictureView(Guid MediaId, string? Caption);

/// <summary>
/// A published business page as anyone sees it at `/p/&lt;slug&gt;` (docs/52 section 5, task M-2). Public fields only:
/// the organization's id is here to sign the pictures' URLs and never leaves the API. No person, no phone number, no
/// verification numbers, no subscription.
/// </summary>
public sealed record PublicBusinessView(
    Guid OrganizationId,
    string Slug,
    string DisplayName,
    string? About,
    int? YearsInBusiness,
    bool Verified,
    IReadOnlyList<TradeView> Trades,
    IReadOnlyList<CityView> Cities,
    IReadOnlyList<PriceLineView> PriceLines,
    IReadOnlyList<PublicPictureView> Pictures,
    RatingView Rating,
    int? ResponseMinutes = null,
    string? Phone = null,
    bool Emergency = false,
    IReadOnlyList<HoursDay>? Hours = null,
    IReadOnlyList<LicenceBadge>? Licences = null);

/// <summary>A published business, as the reviews routes find it by its slug (task M-8).</summary>
public sealed record PublishedBusiness(Guid Id, string Slug, string DisplayName);

/// <summary>
/// Finds a published business page by its slug for `GET /api/v1/public/businesses/{slug}`. Read as the platform role,
/// since no tenant is known, like <see cref="MarketplaceReferenceData"/>; every
/// statement names the one organization the slug resolved to, so nothing of another business is read.
/// </summary>
public interface IPublicBusinessPages
{
    /// <summary>The page, or null when the slug is unknown or the page is not published.</summary>
    Task<PublicBusinessView?> FindAsync(string slug, CancellationToken cancellationToken);
}

public sealed class PublicBusinessPages(IDataSourceProvider dataSources) : IPublicBusinessPages
{
    /// <summary>
    /// Published means rule R-1 as stored (`listed`), checked again at read time where it can go stale between writes:
    /// the organization is active, the business is still approved, and its subscription is live (`trialing`,
    /// `active`, or `past_due` and `grace` while rule R-2's grace runs; not `restricted` or `canceled`).
    /// </summary>
    private const string PageSql =
        $"""
        SELECT o.id, o.slug, o.display_name, b.about, b.years_in_business,
               (SELECT d.response_minutes_p50 FROM marketplace.directory_entries d WHERE d.organization_id = o.id),
               CASE WHEN b.show_phone THEN b.contact_phone END, b.emergency_24_7
        {PublishedFrom}
        """;

    /// <summary>The published business by slug ($1); shared with the reviews routes so both mean the same thing.</summary>
    private const string PublishedFrom =
        """
        FROM organizations.organizations o
        JOIN marketplace.businesses b ON b.organization_id = o.id
        WHERE o.slug = $1
          AND o.status = 'active'
          AND b.listed
          AND b.verification_status = 'approved'
          AND EXISTS (
              SELECT 1 FROM billing.subscriptions s
              WHERE s.organization_id = o.id AND s.state IN ('trialing', 'active', 'past_due', 'grace'))
        """;

    /// <summary>The published business behind <paramref name="slug"/>, or null, inside the caller's platform-role unit of work.</summary>
    internal static async Task<PublishedBusiness?> FindPublishedAsync(UnitOfWork unitOfWork, string slug, CancellationToken cancellationToken)
    {
        if (slug.Length is < 3 or > 40)
        {
            return null;
        }

        await using var command = unitOfWork.Command($"SELECT o.id, o.slug, o.display_name {PublishedFrom}", slug);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        return await reader.ReadAsync(cancellationToken) ? new PublishedBusiness(reader.GetGuid(0), reader.GetString(1), reader.GetString(2)) : null;
    }

    public async Task<PublicBusinessView?> FindAsync(string slug, CancellationToken cancellationToken)
    {
        if (slug.Length is < 3 or > 40)
        {
            return null;
        }

        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        Guid id;
        string foundSlug;
        string displayName;
        string? about;
        int? years;
        int? responseMinutes;
        string? phone;
        bool emergency;
        await using (var read = unitOfWork.Command(PageSql, slug))
        await using (var reader = await read.ExecuteReaderAsync(cancellationToken))
        {
            if (!await reader.ReadAsync(cancellationToken))
            {
                return null;
            }

            id = reader.GetGuid(0);
            foundSlug = reader.GetString(1);
            displayName = reader.GetString(2);
            about = reader.IsDBNull(3) ? null : reader.GetString(3);
            years = reader.IsDBNull(4) ? null : reader.GetInt16(4);
            responseMinutes = reader.IsDBNull(5) ? null : reader.GetInt32(5);
            phone = reader.IsDBNull(6) ? null : reader.GetString(6);
            emergency = reader.GetBoolean(7);
        }

        var trades = await ListAsync(
            unitOfWork,
            "SELECT t.id, t.slug, t.name_he, t.licensed FROM marketplace.business_trades bt JOIN marketplace.trades t ON t.id = bt.trade_id WHERE bt.organization_id = $1 AND t.active ORDER BY t.position, t.slug",
            id,
            reader => new TradeView(reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.GetBoolean(3)),
            cancellationToken);
        var cities = await ListAsync(
            unitOfWork,
            "SELECT c.id, c.slug, c.name_he, c.area_slug FROM marketplace.business_cities bc JOIN marketplace.cities c ON c.id = bc.city_id WHERE bc.organization_id = $1 AND c.active ORDER BY c.position, c.slug",
            id,
            reader => new CityView(reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.GetString(3)),
            cancellationToken);
        var lines = await ListAsync(
            unitOfWork,
            "SELECT id, label, price_from_ils, price_to_ils FROM marketplace.price_lines WHERE organization_id = $1 ORDER BY position",
            id,
            reader => new PriceLineView(reader.GetGuid(0), reader.GetString(1), reader.IsDBNull(2) ? null : reader.GetInt32(2), reader.IsDBNull(3) ? null : reader.GetInt32(3)),
            cancellationToken);
        var pictures = await ListAsync(
            unitOfWork,
            """
            SELECT p.media_id, p.caption FROM marketplace.business_pictures p
            JOIN media.media_objects m ON m.organization_id = p.organization_id AND m.id = p.media_id
            WHERE p.organization_id = $1 AND m.status = 'ready'
            ORDER BY p.position, p.media_id
            """,
            id,
            reader => new PublicPictureView(reader.GetGuid(0), reader.IsDBNull(1) ? null : reader.GetString(1)),
            cancellationToken);

        var rating = await ReviewService.RatingAsync(unitOfWork, id, cancellationToken);
        var licences = await BusinessLicences.BadgesAsync(unitOfWork, id, cancellationToken);
        var hours = (await BusinessContactService.ReadHoursAsync(unitOfWork, id, cancellationToken)).Days;
        return new PublicBusinessView(
            id, foundSlug, displayName, about, years, Verified: true, trades, cities, lines, pictures, rating, responseMinutes,
            phone, emergency, hours.Any(d => d.Ranges.Count > 0) ? hours : null, licences);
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
}
