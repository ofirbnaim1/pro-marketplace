using System.Globalization;
using Microsoft.AspNetCore.Mvc;
using ProMarket.Api.Tenancy;
using ProMarket.Contracts.Api.Marketplace;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.RateLimits;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Marketplace.Application;
using ProMarket.Platform.Modules.Marketplace.Domain;

namespace ProMarket.Api.Endpoints;

/// <summary>
/// The marketplace's first slice (docs/52 section 5, task M-1): the trades and cities for anyone, and the owner's
/// business page, trades and service cities. The business is the tenant the route filter resolved from the caller's
/// own membership; the request body never names it. The service holds the rules; these handlers translate HTTP.
/// </summary>
public static class MarketplaceEndpoints
{
    /// <summary>Reference data changes only with a migration: an hour in any cache (docs/52 section 5).</summary>
    private const string ReferenceCaching = "public, max-age=3600";

    /// <summary>A business page changes with its owner's edits: five minutes in any cache, well inside the pictures' hour.</summary>
    private const string BusinessCaching = "public, max-age=300";

    /// <summary>The directory follows listings within a minute (docs/54 section 3).</summary>
    private const string DirectoryCaching = "public, max-age=60";

    public static IEndpointRouteBuilder MapMarketplaceEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var anyone = endpoints.MapPublicMarketplaceGroup();
        anyone.MapGet("/trades", TradesAsync).AllowAnonymous().WithName("listTrades").Produces<TradeListResponse>();
        anyone.MapGet("/cities", CitiesAsync).AllowAnonymous().WithName("listCities").Produces<CityListResponse>();
        anyone.MapGet("/businesses/{slug}", PublicBusinessAsync).AllowAnonymous().WithName("getPublicBusiness").Produces<PublicBusinessResponse>();
        // Task CONTACT-1: an anonymous click counter for the page's call and WhatsApp buttons (no personal data).
        anyone.MapPost("/businesses/{slug}/contact-events", ContactEventAsync).AllowAnonymous().WithName("recordContactEvent").Produces(StatusCodes.Status204NoContent);
        anyone.MapGet("/directory", DirectoryAsync).AllowAnonymous().WithName("searchDirectory").Produces<DirectoryPageResponse>();
        anyone.MapGet("/directory/counts", DirectoryCountsAsync).AllowAnonymous().WithName("listDirectoryCounts").Produces<DirectoryCountListResponse>();
        anyone.MapGet("/directory/slugs", DirectorySlugsAsync).AllowAnonymous().WithName("listDirectorySlugs").Produces<DirectorySlugPageResponse>();

        var tenant = endpoints.MapTenantGroup();
        tenant.MapGet("/business/page", GetPageAsync).RequirePermission(Permissions.MarketplacePageEdit).WithName("getBusinessPage").Produces<BusinessPageResponse>();
        tenant.MapPut("/business/page", UpdatePageAsync).RequirePermission(Permissions.MarketplacePageEdit).WithName("updateBusinessPage").Produces<BusinessPageResponse>();
        tenant.MapPut("/business/trades", SetTradesAsync).RequirePermission(Permissions.MarketplacePageEdit).WithName("setBusinessTrades").Produces<BusinessPageResponse>();
        tenant.MapPut("/business/cities", SetCitiesAsync).RequirePermission(Permissions.MarketplacePageEdit).WithName("setBusinessCities").Produces<BusinessPageResponse>();
        // The console's page editor (task M-2): the owner's publish switch and the pictures of work.
        tenant.MapPut("/business/publication", SetPublicationAsync).RequirePermission(Permissions.MarketplacePageEdit).WithName("setBusinessPublication").Produces<BusinessPageResponse>();
        // Tasks CONTACT-1 and HOURS-1: the public contact phone and the opening hours.
        tenant.MapGet("/business/contact", GetContactAsync).RequirePermission(Permissions.MarketplacePageEdit).WithName("getBusinessContact").Produces<BusinessContactResponse>();
        tenant.MapPut("/business/contact", SetContactAsync).RequirePermission(Permissions.MarketplacePageEdit).WithName("setBusinessContact").Produces<BusinessContactResponse>();
        tenant.MapGet("/business/hours", GetHoursAsync).RequirePermission(Permissions.MarketplacePageEdit).WithName("getBusinessHours").Produces<BusinessHoursResponse>();
        tenant.MapPut("/business/hours", SetHoursAsync).RequirePermission(Permissions.MarketplacePageEdit).WithName("setBusinessHours").Produces<BusinessHoursResponse>();
        // Rule R-7 (task INQ-2): the owner lifts a pause for unanswered inquiries.
        tenant.MapPost("/business/resume", ResumeAsync).RequirePermission(Permissions.MarketplacePageEdit).WithName("resumeBusinessListing").Produces<BusinessPageResponse>();
        tenant.MapGet("/business/pictures", ListPicturesAsync).RequirePermission(Permissions.MarketplacePageEdit).WithName("listBusinessPictures").Produces<BusinessPictureListResponse>();
        tenant.MapPut("/business/pictures", ArrangePicturesAsync).RequirePermission(Permissions.MarketplacePageEdit).WithName("arrangeBusinessPictures").Produces<BusinessPictureListResponse>();
        tenant.MapDelete("/business/pictures/{mediaId:guid}", RemovePictureAsync).RequirePermission(Permissions.MarketplacePageEdit).WithName("removeBusinessPicture").Produces(StatusCodes.Status204NoContent);

        return endpoints;
    }

    private static async Task<IResult> TradesAsync(HttpContext httpContext, IMarketplaceReferenceData reference)
    {
        var trades = await reference.TradesAsync(httpContext.RequestAborted);
        httpContext.Response.Headers.CacheControl = ReferenceCaching;
        return Results.Ok(new TradeListResponse([.. trades.Select(ToResponse)]));
    }

    private static async Task<IResult> CitiesAsync(HttpContext httpContext, IMarketplaceReferenceData reference)
    {
        var cities = await reference.CitiesAsync(httpContext.RequestAborted);
        httpContext.Response.Headers.CacheControl = ReferenceCaching;
        return Results.Ok(new CityListResponse([.. cities.Select(ToResponse)]));
    }

    /// <summary>
    /// Task M-2: a published business page by its slug, public fields only. An unknown slug and a page that is not
    /// published answer the same 404, so neither can be told from the other.
    /// </summary>
    private static async Task<IResult> PublicBusinessAsync(HttpContext httpContext, string slug, IPublicBusinessPages pages)
    {
        var page = await pages.FindAsync(slug, httpContext.RequestAborted)
            ?? throw new DomainRuleViolationException(ViolationKind.NotFound, "business.not_found", "There is no such business page.");
        httpContext.Response.Headers.CacheControl = BusinessCaching;
        return Results.Ok(new PublicBusinessResponse(
            page.Slug,
            page.DisplayName,
            page.About,
            page.YearsInBusiness,
            page.Verified,
            [.. page.Trades.Select(ToResponse)],
            [.. page.Cities.Select(ToResponse)],
            [.. page.PriceLines.Select(l => new PriceLineResponse(l.Id, l.Label, l.PriceFromIls, l.PriceToIls))],
            [.. page.Pictures
                .Select(p => (Url: MediaLinks.UrlFor(page.OrganizationId, p.MediaId), p.Caption))
                .Where(p => p.Url is not null)
                .Select(p => new PublicBusinessPictureResponse(p.Url!, p.Caption))],
            ReviewEndpoints.ToResponse(page.Rating),
            page.ResponseMinutes,
            page.Phone,
            page.Emergency,
            page.Hours is null ? null : [.. page.Hours.Select(ToResponse)],
            [.. (page.Licences ?? []).Select(l => new LicenceBadgeResponse(l.TradeSlug, l.LicenceType, l.LicenceLabel, l.ExpiresOn))]));
    }

    /// <summary>Contact clicks per address per hour: a person taps a button a few times, a script many.</summary>
    public const int ContactEventsPerAddressPerHour = 60;

    /// <summary>
    /// Task CONTACT-1: counts one tap on "call" or "WhatsApp" for a business that shows its phone. Anonymous, no body
    /// beyond the kind, nothing about the caller is stored (the address only feeds the rate limiter). 204 either way, so
    /// the route says nothing about which businesses show a phone.
    /// </summary>
    private static async Task<IResult> ContactEventAsync(HttpContext httpContext, string slug, ContactEventRequest request, IContactClicks clicks, IClientRateLimiter limiter)
    {
        BusinessContactRules.ClickKind(request.Kind);
        if (ClientAddress.Of(httpContext) is { } address)
        {
            await limiter.HitAsync("contact_event.ip", address, ContactEventsPerAddressPerHour, httpContext.RequestAborted);
        }

        await clicks.RecordAsync(slug, request.Kind, httpContext.RequestAborted);
        return Results.NoContent();
    }

    private static async Task<IResult> GetContactAsync(HttpContext httpContext, IBusinessContactService contact) =>
        Results.Ok(ToResponse(await contact.GetContactAsync(TenantRouteFilter.Current(httpContext), httpContext.RequestAborted)));

    private static async Task<IResult> SetContactAsync(HttpContext httpContext, SetBusinessContactRequest request, IBusinessContactService contact) =>
        Results.Ok(ToResponse(await contact.SetContactAsync(TenantRouteFilter.Current(httpContext), request.Phone, request.ShowPhone, httpContext.RequestAborted)));

    private static async Task<IResult> GetHoursAsync(HttpContext httpContext, IBusinessContactService contact) =>
        Results.Ok(ToResponse(await contact.GetHoursAsync(TenantRouteFilter.Current(httpContext), httpContext.RequestAborted)));

    private static async Task<IResult> SetHoursAsync(HttpContext httpContext, SetBusinessHoursRequest request, IBusinessContactService contact)
    {
        var days = request.Days?.Select(d => d is null ? null : new HoursDayInput(d.Weekday, d.Ranges?.Select(r => r is null ? null : new HoursRangeInput(r.Opens, r.Closes)).ToList())).ToList();
        return Results.Ok(ToResponse(await contact.SetHoursAsync(TenantRouteFilter.Current(httpContext), request.Emergency, days, httpContext.RequestAborted)));
    }

    /// <summary>
    /// Task M-3: the directory by trade and city (both optional), free text and a minimum rating, ranked (docs/54
    /// section 4), 20 a page by default. An unknown trade or city is 404, so a landing page for it is not found.
    /// </summary>
    private static async Task<IResult> DirectoryAsync(
        HttpContext httpContext,
        IPublicDirectory directory,
        string? trade,
        string? city,
        string? q,
        decimal? minRating,
        string? sort,
        string? cursor,
        int? limit,
        bool? openNow,
        bool? emergency)
    {
        var page = await directory.SearchAsync(
            new DirectoryQuery(trade, city, q, minRating, string.IsNullOrEmpty(cursor) ? null : cursor, limit ?? PublicDirectory.DefaultLimit, sort, openNow ?? false, emergency ?? false),
            httpContext.RequestAborted);
        httpContext.Response.Headers.CacheControl = DirectoryCaching;
        return Results.Ok(new DirectoryPageResponse(
            page.Trade is { } t ? ToResponse(t) : null,
            page.City is { } c ? ToResponse(c) : null,
            [.. page.Items.Select(ToCard)],
            page.NextCursor));
    }

    /// <summary>One directory card; shared with the customer's favorites list.</summary>
    internal static DirectoryEntryResponse ToCard(DirectoryEntryView e) =>
        new(
            e.Slug,
            e.DisplayName,
            e.Summary,
            MediaLinks.UrlFor(e.OrganizationId, e.CoverMediaId),
            e.RatingAverage,
            e.RatingCount,
            e.YearsInBusiness,
            e.Verified,
            e.PriceFromIls,
            e.ResponseMinutes,
            [.. e.Trades.Select(ToResponse)],
            [.. e.Cities.Select(ToResponse)],
            e.Emergency,
            e.OpenNow,
            e.LicenceLabel);

    /// <summary>Every trade and city pair with a listed business, for the home page and the landing pages (M-3, M-4).</summary>
    private static async Task<IResult> DirectoryCountsAsync(HttpContext httpContext, IPublicDirectory directory)
    {
        var counts = await directory.CountsAsync(httpContext.RequestAborted);
        httpContext.Response.Headers.CacheControl = DirectoryCaching;
        return Results.Ok(new DirectoryCountListResponse([.. counts.Select(c => new DirectoryCountResponse(c.Trade, c.City, c.Businesses))]));
    }

    private static async Task<IResult> DirectorySlugsAsync(HttpContext httpContext, IPublicDirectory directory, string? cursor, int? limit)
    {
        var page = await directory.SlugsAsync(string.IsNullOrEmpty(cursor) ? null : cursor, limit ?? PublicDirectory.MaxSlugLimit, httpContext.RequestAborted);
        httpContext.Response.Headers.CacheControl = DirectoryCaching;
        return Results.Ok(new DirectorySlugPageResponse(page.Slugs, page.NextCursor));
    }

    private static async Task<IResult> GetPageAsync(HttpContext httpContext, IMarketplaceService marketplace) =>
        Results.Ok(ToResponse(await marketplace.GetPageAsync(TenantRouteFilter.Current(httpContext), httpContext.RequestAborted)));

    private static async Task<IResult> UpdatePageAsync(
        HttpContext httpContext,
        UpdateBusinessPageRequest request,
        [FromHeader(Name = "If-Match")] string? ifMatch,
        IMarketplaceService marketplace)
    {
        var changes = new BusinessPageChanges(
            request.About,
            request.YearsInBusiness,
            request.PriceLines?.Select(l => new PriceLineInput(l?.Label, l?.PriceFromIls, l?.PriceToIls)).ToList());
        var page = await marketplace.UpdatePageAsync(TenantRouteFilter.Current(httpContext), changes, OrganizationEndpoints.ParseVersion(ifMatch), httpContext.RequestAborted);
        return Results.Ok(ToResponse(page));
    }

    private static async Task<IResult> SetTradesAsync(HttpContext httpContext, SetBusinessTradesRequest request, IMarketplaceService marketplace) =>
        Results.Ok(ToResponse(await marketplace.SetTradesAsync(TenantRouteFilter.Current(httpContext), request.TradeIds, httpContext.RequestAborted)));

    private static async Task<IResult> SetCitiesAsync(HttpContext httpContext, SetBusinessCitiesRequest request, IMarketplaceService marketplace) =>
        Results.Ok(ToResponse(await marketplace.SetCitiesAsync(TenantRouteFilter.Current(httpContext), request.CityIds, httpContext.RequestAborted)));

    private static async Task<IResult> SetPublicationAsync(HttpContext httpContext, SetBusinessPublicationRequest request, IMarketplaceService marketplace)
    {
        var published = request.Published
            ?? throw new DomainRuleViolationException(ViolationKind.Validation, "published.required", "Say whether the page is published.", "published");
        return Results.Ok(ToResponse(await marketplace.SetPublishedAsync(TenantRouteFilter.Current(httpContext), published, httpContext.RequestAborted)));
    }

    private static async Task<IResult> ResumeAsync(HttpContext httpContext, IMarketplaceService marketplace) =>
        Results.Ok(ToResponse(await marketplace.ResumeAsync(TenantRouteFilter.Current(httpContext), httpContext.RequestAborted)));

    private static async Task<IResult> ListPicturesAsync(HttpContext httpContext, IMarketplaceService marketplace) =>
        Results.Ok(ToResponse(await marketplace.ListPicturesAsync(TenantRouteFilter.Current(httpContext), httpContext.RequestAborted)));

    private static async Task<IResult> ArrangePicturesAsync(HttpContext httpContext, ArrangeBusinessPicturesRequest request, IMarketplaceService marketplace)
    {
        var pictures = request.Pictures?.Select(p => p is null ? null : new PictureInput(p.MediaId, p.Caption)).ToList();
        return Results.Ok(ToResponse(await marketplace.ArrangePicturesAsync(TenantRouteFilter.Current(httpContext), pictures, httpContext.RequestAborted)));
    }

    private static async Task<IResult> RemovePictureAsync(HttpContext httpContext, Guid mediaId, IMarketplaceService marketplace)
    {
        await marketplace.RemovePictureAsync(TenantRouteFilter.Current(httpContext), mediaId, httpContext.RequestAborted);
        return Results.NoContent();
    }

    private static BusinessPictureListResponse ToResponse(IReadOnlyList<BusinessPictureView> pictures) =>
        new(
            [.. pictures.Select(p => new BusinessPictureResponse(p.MediaId, MediaLinks.Url(p.MediaId), MediaLinks.Url(p.MediaId, small: true), p.Caption, p.Width, p.Height))],
            BusinessPageRules.MaxPictures);

    private static BusinessContactResponse ToResponse(BusinessContactView v) =>
        new(v.Phone, v.ShowPhone, new ContactClickCountsResponse(v.Last30Days.Calls, v.Last30Days.WhatsApp));

    private static BusinessHoursResponse ToResponse(BusinessHoursView v) => new(v.Emergency, [.. v.Days.Select(ToResponse)]);

    internal static HoursDayResponse ToResponse(HoursDay d) =>
        new(d.Weekday, [.. d.Ranges.Select(r => new HoursRangeResponse(OpeningHours.Format(r.OpensMinute), OpeningHours.Format(r.ClosesMinute)))]);

    private static TradeResponse ToResponse(TradeView t) => new(t.Id, t.Slug, t.Name, t.Licensed);

    private static CityResponse ToResponse(CityView c) => new(c.Id, c.Slug, c.Name, c.Area);

    private static BusinessPageResponse ToResponse(BusinessPageView p) =>
        new(
            p.Slug,
            p.DisplayName,
            p.About,
            p.YearsInBusiness,
            p.VerificationStatus,
            new BusinessListingResponse(p.Listed, p.ListingMissing),
            [.. p.Trades.Select(ToResponse)],
            [.. p.Cities.Select(ToResponse)],
            [.. p.PriceLines.Select(l => new PriceLineResponse(l.Id, l.Label, l.PriceFromIls, l.PriceToIls))],
            p.PictureCount,
            p.Version.ToString(CultureInfo.InvariantCulture),
            p.Published,
            p.PausedAt);
}
