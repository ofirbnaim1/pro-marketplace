using ProMarket.Api.DependencyInjection;

namespace ProMarket.Api.Tenancy;

/// <summary>
/// The three kinds of authenticated routes (docs/26 section 8). Endpoints are
/// mapped onto one of these groups, never directly, so the scheme and the
/// tenant filter cannot be forgotten.
/// </summary>
public static class RouteGroups
{
    /// <summary>`/api/v1/...` with a customer token and no tenant: session, me, creating a business, joining.</summary>
    public static RouteGroupBuilder MapAccountGroup(this IEndpointRouteBuilder endpoints) =>
        endpoints.MapGroup("/api/v1").RequireAuthorization();

    /// <summary>`/api/v1/organizations/{organizationId}/...` with a customer token and a resolved <c>TenantContext</c>.</summary>
    public static RouteGroupBuilder MapTenantGroup(this IEndpointRouteBuilder endpoints) =>
        endpoints.MapGroup($"/api/v1/organizations/{{{TenantRouteFilter.RouteValue}:guid}}")
            .RequireAuthorization()
            .AddEndpointFilter<TenantRouteFilter>();

    /// <summary>
    /// `/api/v1/public/...`: the marketplace's public reads (docs/52 section 5). Anonymous, cacheable, no person's data;
    /// at the exact spelling only and under a per-address limit.
    /// </summary>
    public static RouteGroupBuilder MapPublicMarketplaceGroup(this IEndpointRouteBuilder endpoints) =>
        endpoints.MapGroup("/api/v1/public")
            .AddEndpointFilter<CanonicalPathFilter>()
            .AddEndpointFilter<PublicRateLimitFilter>();

    /// <summary>`/api/v1/platform/...` with an operator token only (ADR-0023), from a registered operator.</summary>
    public static RouteGroupBuilder MapPlatformGroup(this IEndpointRouteBuilder endpoints) =>
        endpoints.MapGroup("/api/v1/platform")
            .RequireAuthorization(CognitoAuthentication.OperatorPolicy)
            .AddEndpointFilter<OperatorRouteFilter>();
}

/// <summary>
/// A set of endpoints a module adds to the API. Program.cs maps every
/// registered module, so a module plugs in through DI alone.
/// </summary>
public interface IEndpointModule
{
    void Map(IEndpointRouteBuilder endpoints);
}
