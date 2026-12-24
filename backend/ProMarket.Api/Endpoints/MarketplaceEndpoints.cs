using System.Globalization;
using Microsoft.AspNetCore.Mvc;
using ProMarket.Api.Tenancy;
using ProMarket.Contracts.Api.Marketplace;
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

    public static IEndpointRouteBuilder MapMarketplaceEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var anyone = endpoints.MapPublicMarketplaceGroup();
        anyone.MapGet("/trades", TradesAsync).AllowAnonymous().WithName("listTrades").Produces<TradeListResponse>();
        anyone.MapGet("/cities", CitiesAsync).AllowAnonymous().WithName("listCities").Produces<CityListResponse>();

        var tenant = endpoints.MapTenantGroup();
        tenant.MapGet("/business/page", GetPageAsync).RequirePermission(Permissions.MarketplacePageEdit).WithName("getBusinessPage").Produces<BusinessPageResponse>();
        tenant.MapPut("/business/page", UpdatePageAsync).RequirePermission(Permissions.MarketplacePageEdit).WithName("updateBusinessPage").Produces<BusinessPageResponse>();
        tenant.MapPut("/business/trades", SetTradesAsync).RequirePermission(Permissions.MarketplacePageEdit).WithName("setBusinessTrades").Produces<BusinessPageResponse>();
        tenant.MapPut("/business/cities", SetCitiesAsync).RequirePermission(Permissions.MarketplacePageEdit).WithName("setBusinessCities").Produces<BusinessPageResponse>();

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
            p.Version.ToString(CultureInfo.InvariantCulture));
}
