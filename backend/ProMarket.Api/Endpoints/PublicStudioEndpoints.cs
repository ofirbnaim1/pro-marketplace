using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;
using ProMarket.Api.Middleware;
using ProMarket.Api.Tenancy;
using ProMarket.Contracts.Api.Marketing;
using ProMarket.Platform.BuildingBlocks.RateLimits;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Marketing;
using ProMarket.Platform.Modules.Organizations.Application;
using ProMarket.Platform.Modules.Media;
using ProMarket.Platform.Modules.Organizations.Domain;

namespace ProMarket.Api.Endpoints;

/// <summary>
/// A studio's own installable app (docs/35 section 5, W-6, WL4): its web app manifest and its home-screen icons, for
/// anyone, no sign-in. `start_url`, `scope` and `id` are absolute on the members app's origin, because a manifest's
/// URLs resolve against the manifest's own URL (the API) and Chrome drops a scope on another origin than the page.
/// Icons are relative, so they resolve here. An icon URL carries the brand's version and is immutable for a year.
/// </summary>
public static class PublicStudioEndpoints
{
    /// <summary>The PNG names a manifest and iOS ask for (<see cref="StudioIcons.Sizes"/>).</summary>
    private static readonly HashSet<string> IconNames = [.. StudioIcons.Sizes.Select(s => s.Name)];

    private static readonly JsonSerializerOptions Json = new()
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };

    public static IEndpointRouteBuilder MapPublicStudioEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var studio = endpoints.MapPublicStudioGroup();

        studio.MapGet(string.Empty, StudioAsync).AllowAnonymous().WithName("getPublicStudio");
        studio.MapGet("/manifest.webmanifest", ManifestAsync).AllowAnonymous().WithName("getStudioManifest");
        studio.MapGet("/icons/{size}", IconAsync).AllowAnonymous().WithName("getStudioIcon");
        studio.MapGet("/brand", BrandAsync).AllowAnonymous().WithName("getPublicBrand");
        studio.MapGet("/links/{code}", LinkAsync).AllowAnonymous().WithName("getPublicLink");
        studio.MapGet("/cover", StudioCoverAsync).AllowAnonymous().WithName("getPublicStudioCover");
        // Joining needs a customer token and a verified email (docs/37 section 4.3).
        studio.MapPost("/join", JoinAsync).RequireAuthorization().WithName("joinPublicStudio").Produces<PublicJoinResponse>();

        return endpoints;
    }

    /// <summary>docs/37 section 4.2: the page's studio. Picture URLs live an hour, so the cache stays below it.</summary>
    private static async Task<IResult> StudioAsync(HttpContext httpContext, IPublicStudioReads reads)
    {
        var page = await reads.GetStudioAsync(PublicStudioRouteFilter.Current(httpContext), httpContext.RequestAborted);
        var studio = page.Studio;
        httpContext.Response.Headers.CacheControl = "public, max-age=300";
        return Results.Ok(new PublicStudioResponse(
            studio.Slug,
            studio.DisplayName,
            studio.Brand.AppName,
            studio.Brand.AccentId,
            MediaLinks.UrlFor(studio.Id, studio.Brand.LogoMediaId, small: true),
            MediaLinks.UrlFor(studio.Id, page.CoverMediaId),
            page.TimeZone,
            page.HasIntroOffer ? new PublicIntroOfferResponse(page.IntroProductName!, page.IntroPriceAgorot) : null,
            page.OpenJoin));
    }

    /// <summary>SL-1, SL-8, R-1: where a link leads, her first name on a member's own link she shows, the reward on a referral.</summary>
    private static async Task<IResult> LinkAsync(HttpContext httpContext, string code, IPublicStudioReads reads)
    {
        var link = await reads.GetLinkAsync(PublicStudioRouteFilter.Current(httpContext), code, httpContext.RequestAborted);
        httpContext.Response.Headers.CacheControl = "public, max-age=60";
        return Results.Ok(new PublicLinkTargetResponse(
            new MarketingTargetBody(link.TargetKind, link.TargetId),
            link.InviterFirstName,
            link.RewardProductName is { } product ? new PublicLinkRewardResponse(product) : null));
    }

    /// <summary>SL-9: the studio's cover for a link preview, else its icon; the picture's URL lives an hour.</summary>
    private static async Task<IResult> StudioCoverAsync(HttpContext httpContext, IPublicStudioReads reads)
    {
        var studio = PublicStudioRouteFilter.Current(httpContext);
        var page = await reads.GetStudioAsync(studio, httpContext.RequestAborted);
        return Cover(httpContext, studio, MediaLinks.UrlFor(studio.Id, page.CoverMediaId));
    }

    private static IResult Cover(HttpContext httpContext, PublicStudio studio, Uri? picture)
    {
        httpContext.Response.Headers.CacheControl = "public, max-age=300";
        return Results.Redirect(picture?.ToString() ?? $"/api/v1/public/studios/{Uri.EscapeDataString(studio.Slug)}/icons/512?v={studio.Brand.Version}");
    }

    /// <summary>
    /// docs/35 W-4, W-10: what the studio's own app and its sign-in wear, for any active studio, public page on or off.
    /// The manifest already says the name and the accent; the logo is added, and the Instagram handle for a member's card.
    /// </summary>
    private static async Task<IResult> BrandAsync(HttpContext httpContext, IPublicStudioReads reads)
    {
        var studio = PublicStudioRouteFilter.Current(httpContext);
        var handle = await reads.GetInstagramHandleAsync(studio, httpContext.RequestAborted);
        httpContext.Response.Headers.CacheControl = "public, max-age=300";
        return Results.Ok(new PublicBrandResponse(studio.Slug, studio.Brand.AppName, studio.Brand.AccentId, MediaLinks.UrlFor(studio.Id, studio.Brand.LogoMediaId, small: true), handle));
    }

    private static async Task<IResult> JoinAsync(
        HttpContext httpContext,
        [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] PublicJoinRequest? request,
        IAccountDirectory accounts,
        IPublicJoinService joins,
        IClientRateLimiter limiter,
        ClientRateLimits limits)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        if (caller is null)
        {
            return problem!;
        }

        // S-A (board #404): per source address and per account, counted before the join so refused tries count too.
        // The address is API Gateway's source IP, or CloudFront's viewer address on the edge path (ClientAddress).
        if (ClientAddress.Of(httpContext) is { } address)
        {
            await limiter.HitAsync("public.join.ip", address, limits.JoinPerIpPerHour, httpContext.RequestAborted);
        }

        await limiter.HitAsync("public.join.user", caller.UserAccountId.ToString(), limits.JoinPerUserPerHour, httpContext.RequestAborted);

        var studio = PublicStudioRouteFilter.Current(httpContext);
        var correlationId = httpContext.Items[CorrelationIdMiddleware.ItemKey] as string ?? httpContext.TraceIdentifier;
        var joined = await joins.JoinAsync(caller, studio, new PublicJoinRequestView(request?.Src), correlationId, httpContext.RequestAborted);
        return Results.Ok(new PublicJoinResponse(studio.Id, joined.Membership.MembershipId, joined.Created));
    }

    private static IResult ManifestAsync(HttpContext httpContext, AppLinks links)
    {
        var studio = PublicStudioRouteFilter.Current(httpContext);
        var home = $"{links.ClientApp}/s/{Uri.EscapeDataString(studio.Slug)}/";
        var icon = (string name) => $"icons/{name}?v={studio.Brand.Version}";
        var manifest = new
        {
            id = home,
            name = studio.DisplayName,
            short_name = studio.Brand.AppName,
            lang = "he",
            dir = "rtl",
            start_url = home,
            scope = home,
            display = "standalone",
            orientation = "portrait",
            background_color = Brand.PaperHex,
            theme_color = Brand.Accents[studio.Brand.AccentId],
            icons = new object[]
            {
                new { src = icon("192"), sizes = "192x192", type = "image/png", purpose = "any" },
                new { src = icon("512"), sizes = "512x512", type = "image/png", purpose = "any" },
                new { src = icon("512-maskable"), sizes = "512x512", type = "image/png", purpose = "maskable" }
            }
        };

        // The manifest changes with the brand, so phones may keep it only briefly.
        httpContext.Response.Headers.CacheControl = "public, max-age=300";
        return Results.Text(JsonSerializer.Serialize(manifest, Json), "application/manifest+json");
    }

    private static async Task<IResult> IconAsync(HttpContext httpContext, string size, string? v, IMediaStore store)
    {
        if (!IconNames.Contains(size))
        {
            return Results.NotFound();
        }

        var studio = PublicStudioRouteFilter.Current(httpContext);
        byte[]? png = null;
        if (studio.Brand.IconMediaId is { } iconId && store.Available)
        {
            png = await store.ReadAsync(MediaKeys.Icon(studio.Id, iconId, size), MediaService.MaxUploadBytes, httpContext.RequestAborted);
        }

        // No icon (W-2): the studio's initials on its accent. An icon whose PNG can't be read now gets them too.
        var missing = png is null && studio.Brand.IconMediaId is not null;
        png ??= StudioIcons.RenderInitials(studio.DisplayName, Brand.Accents[studio.Brand.AccentId], size);
        // A year of cache only for the URL that names the brand's current version (#387 review): a request without
        // `v`, with an old one, or for a PNG that can't be read now is kept for a minute, so a rebrand shows.
        var current = !missing && v == studio.Brand.Version.ToString(System.Globalization.CultureInfo.InvariantCulture);
        httpContext.Response.Headers.CacheControl = current ? "public, max-age=31536000, immutable" : "public, max-age=60";
        return Results.Bytes(png, "image/png");
    }
}
