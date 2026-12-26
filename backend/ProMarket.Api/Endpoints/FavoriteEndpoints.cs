using ProMarket.Api.Tenancy;
using ProMarket.Contracts.Api.Marketplace;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Marketplace.Application;

namespace ProMarket.Api.Endpoints;

/// <summary>
/// A signed-in customer's saved businesses (task FAV-1, docs/52 section 7): `/api/v1/me/favorites`. Account routes, so
/// the caller is the account behind the token and a list is never anyone else's. The service holds the rules.
/// </summary>
public static class FavoriteEndpoints
{
    public static IEndpointRouteBuilder MapFavoriteEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var account = endpoints.MapAccountGroup();
        account.MapGet("/me/favorites", ListAsync).WithName("listMyFavorites").Produces<FavoriteListResponse>();
        account.MapGet("/me/favorites/slugs", SlugsAsync).WithName("listMyFavoriteSlugs").Produces<FavoriteSlugListResponse>();
        account.MapPut("/me/favorites/{slug}", AddAsync).WithName("addMyFavorite").Produces(StatusCodes.Status204NoContent);
        account.MapDelete("/me/favorites/{slug}", RemoveAsync).WithName("removeMyFavorite").Produces(StatusCodes.Status204NoContent);
        return endpoints;
    }

    private static async Task<IResult> ListAsync(HttpContext httpContext, IAccountDirectory accounts, IFavoriteService favorites)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        if (caller is null)
        {
            return problem!;
        }

        var items = await favorites.ListAsync(caller.UserAccountId, httpContext.RequestAborted);
        return Results.Ok(new FavoriteListResponse([.. items.Select(MarketplaceEndpoints.ToCard)]));
    }

    private static async Task<IResult> SlugsAsync(HttpContext httpContext, IAccountDirectory accounts, IFavoriteService favorites)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        return caller is null ? problem! : Results.Ok(new FavoriteSlugListResponse(await favorites.SlugsAsync(caller.UserAccountId, httpContext.RequestAborted)));
    }

    private static async Task<IResult> AddAsync(HttpContext httpContext, string slug, IAccountDirectory accounts, IFavoriteService favorites)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        if (caller is null)
        {
            return problem!;
        }

        await favorites.AddAsync(caller.UserAccountId, slug, httpContext.RequestAborted);
        return Results.NoContent();
    }

    private static async Task<IResult> RemoveAsync(HttpContext httpContext, string slug, IAccountDirectory accounts, IFavoriteService favorites)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        if (caller is null)
        {
            return problem!;
        }

        await favorites.RemoveAsync(caller.UserAccountId, slug, httpContext.RequestAborted);
        return Results.NoContent();
    }
}
