using System.Globalization;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using ProMarket.Api.Tenancy;
using ProMarket.Contracts.Api.Marketing;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.RateLimits;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Marketing;

namespace ProMarket.Api.Endpoints;

/// <summary>
/// The business's public page settings and links (docs/37). Any member of the business may read whether the page
/// is on (the console's "פרסום" builds links from it); owners and admins change it.
/// </summary>
public static class MarketingEndpoints
{
    public static IEndpointRouteBuilder MapMarketingEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var tenant = endpoints.MapTenantGroup();

        tenant.MapGet("/public-page", GetAsync).RequirePermission(Permissions.OrganizationView).WithName("getPublicPage").Produces<PublicPageResponse>();
        tenant.MapPut("/public-page", UpdateAsync).RequirePermission(Permissions.OrganizationSettingsManage).WithName("updatePublicPage").Produces<PublicPageResponse>();
        tenant.MapPost("/marketing/links", CreateLinkAsync).RequirePermission(Permissions.MarketingPublish).WithName("createMarketingLink").Produces<MarketingLinkResponse>(StatusCodes.Status201Created);
        // A read, so off the link limit (S-A): the profile's card reads it on every visit ([O]'s finding on board #530).
        tenant.MapGet("/me/share-link", ReadShareLinkAsync).RequirePermission(Permissions.OrganizationView).WithName("readMyShareLink").Produces<MyShareLinkResponse>();
        tenant.MapPost("/me/share-link", ShareLinkAsync).RequirePermission(Permissions.OrganizationView).WithName("getMyShareLink").Produces<MarketingLinkResponse>();
        tenant.MapGet("/reports/sources", ReportAsync).RequirePermission(Permissions.ReportsView).WithName("getSourceReport").Produces<SourceReportResponse>();

        return endpoints;
    }

    private static async Task<IResult> GetAsync(HttpContext httpContext, IPublicPageService pages) =>
        Results.Ok(ToResponse(await pages.GetAsync(TenantRouteFilter.Current(httpContext), httpContext.RequestAborted)));

    private static async Task<IResult> UpdateAsync(
        HttpContext httpContext,
        UpdatePublicPageRequest request,
        [FromHeader(Name = "If-Match")] string? ifMatch,
        IPublicPageService pages)
    {
        var updated = await pages.UpdateAsync(
            TenantRouteFilter.Current(httpContext),
            new PublicPageChanges(
                request.Enabled,
                request.OpenJoin,
                SentText(request.InstagramHandle, "instagramHandle")),
            OrganizationEndpoints.ParseVersion(ifMatch),
            httpContext.RequestAborted);
        return Results.Ok(ToResponse(updated));
    }

    /// <summary>Left out: null (kept). Sent as null: a <see cref="Sent{T}"/> of null (cleared). Anything else: the text, or 400.</summary>
    private static Sent<string?>? SentText(JsonElement element, string field) => element.ValueKind switch
    {
        JsonValueKind.Undefined => null,
        JsonValueKind.Null => new Sent<string?>(null),
        JsonValueKind.String => new Sent<string?>(element.GetString()),
        _ => throw new DomainRuleViolationException(ViolationKind.Validation, $"{field}.invalid", "Use text or null.", field)
    };

    private static async Task<IResult> CreateLinkAsync(HttpContext httpContext, CreateMarketingLinkRequest request, IMarketingLinkService links, AppLinks apps, IClientRateLimiter limiter, ClientRateLimits limits)
    {
        var tenant = TenantRouteFilter.Current(httpContext);
        await limiter.HitAsync("marketing.links.user", tenant.UserAccountId.ToString(), limits.LinksPerUserPerHour, httpContext.RequestAborted);
        var link = await links.CreateAsync(tenant, new NewMarketingLink(request.Channel, request.Template, request.Target?.Kind), httpContext.RequestAborted);
        return Results.Created($"/api/v1/organizations/{tenant.OrganizationId}/marketing/links/{link.Id}", LinkResponse(link, apps));
    }

    /// <summary>The customer-app address of a link: the business's own app, `/s/{slug}/`, with the source code.</summary>
    private static MarketingLinkResponse LinkResponse(MarketingLinkView link, AppLinks apps)
    {
        var path = $"/s/{Uri.EscapeDataString(link.Slug)}/";
        return new MarketingLinkResponse(link.Id, link.Code, link.Channel, link.Template, new Uri($"{apps.ClientApp}{path}?src={link.Code}"), link.CreatedAt,
            new MarketingTargetBody(link.TargetKind), link.ShowName);
    }

    private static async Task<IResult> ShareLinkAsync(HttpContext httpContext, ShareLinkRequest request, IMemberMarketingService members, AppLinks apps, IClientRateLimiter limiter, ClientRateLimits limits)
    {
        var tenant = TenantRouteFilter.Current(httpContext);
        // One limit for every link a person makes, the studio's and their own (S-A, board #404).
        await limiter.HitAsync("marketing.links.user", tenant.UserAccountId.ToString(), limits.LinksPerUserPerHour, httpContext.RequestAborted);
        var link = await members.ShareLinkAsync(tenant, request.Channel, httpContext.RequestAborted, request.ShowName);
        return Results.Ok(LinkResponse(link, apps));
    }

    private static async Task<IResult> ReadShareLinkAsync(HttpContext httpContext, string? channel, IMemberMarketingService members, AppLinks apps)
    {
        var mine = await members.ReadShareLinkAsync(TenantRouteFilter.Current(httpContext), channel, httpContext.RequestAborted);
        return Results.Ok(new MyShareLinkResponse(mine.Link is { } link ? LinkResponse(link, apps) : null));
    }

    private static async Task<IResult> ReportAsync(HttpContext httpContext, int? days, IMarketingLinkService links)
    {
        var report = await links.ReportAsync(TenantRouteFilter.Current(httpContext), days ?? 7, httpContext.RequestAborted);
        return Results.Ok(new SourceReportResponse(
            report.Days,
            [.. report.ByChannel.Select(c => new ChannelSourceResponse(c.Channel, c.Members))],
            [.. report.ByLink.Select(l => new LinkSourceResponse(l.LinkId, l.Code, l.Channel, l.Template, l.CreatedAt, l.Members, new MarketingTargetBody(l.TargetKind)))],
            [.. report.ByTarget.Select(t => new TargetSourceResponse(t.Kind, t.Members))]));
    }

    private static PublicPageResponse ToResponse(PublicPageView p) =>
        new(p.Enabled, p.OpenJoin, p.Version.ToString(CultureInfo.InvariantCulture), p.InstagramHandle);
}
