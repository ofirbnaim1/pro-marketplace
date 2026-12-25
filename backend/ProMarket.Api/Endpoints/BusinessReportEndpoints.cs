using ProMarket.Api.Tenancy;
using ProMarket.Contracts.Api.Marketplace;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Marketplace.Application;

namespace ProMarket.Api.Endpoints;

/// <summary>
/// Page statistics and the monthly report (GROW-1, migration 0170): an anonymous beacon counts a page view or the start
/// of a contact on a published business page, and the owner reads the month's report. Counting is a separate POST
/// because the edge caches the page's GET reads. The services hold the rules; these handlers translate HTTP.
/// </summary>
public static class BusinessReportEndpoints
{
    public static IEndpointRouteBuilder MapBusinessReportEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var anyone = endpoints.MapPublicMarketplaceGroup();
        anyone.MapPost("/businesses/{slug}/view", RecordAsync).AllowAnonymous().WithName("recordBusinessPageEvent").Produces(StatusCodes.Status204NoContent);

        var tenant = endpoints.MapTenantGroup();
        tenant.MapGet("/business/report", ReportAsync).RequirePermission(Permissions.MarketplacePageEdit).WithName("getBusinessReport").Produces<BusinessReportResponse>();

        return endpoints;
    }

    /// <summary>
    /// Always 204, whether the slug is a published page or not: the beacon never fails a page and never tells a visitor
    /// which slugs exist. The per-address public limit (120 a minute) applies to the group.
    /// </summary>
    private static async Task<IResult> RecordAsync(HttpContext httpContext, string slug, string? @event, IBusinessStats stats)
    {
        await stats.RecordAsync(slug, BusinessStatEvents.Of(@event), httpContext.RequestAborted);
        httpContext.Response.Headers.CacheControl = "no-store";
        return Results.NoContent();
    }

    private static async Task<IResult> ReportAsync(HttpContext httpContext, string? month, IBusinessReportService reports)
    {
        var report = await reports.GetAsync(TenantRouteFilter.Current(httpContext), month, httpContext.RequestAborted);
        httpContext.Response.Headers.CacheControl = "private, no-store";
        return Results.Ok(new BusinessReportResponse(report.Month, report.PreviousMonth, ToResponse(report.Current), ToResponse(report.Previous), new OverallRatingResponse(report.Overall.Average, report.Overall.Count)));
    }

    private static BusinessMonthStatsResponse ToResponse(BusinessMonthStats s) =>
        new(s.PageViews, s.ContactStarts, s.Inquiries, s.InquiriesWon, s.FirstReplyMinutes, s.NewReviews, s.RatingAverage);
}
