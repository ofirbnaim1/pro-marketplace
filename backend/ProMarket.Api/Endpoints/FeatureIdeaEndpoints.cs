using ProMarket.Api.Middleware;
using ProMarket.Api.Tenancy;
using ProMarket.Contracts.Api.Marketplace;
using ProMarket.Platform.BuildingBlocks.RateLimits;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Marketplace.Application;

namespace ProMarket.Api.Endpoints;

/// <summary>
/// Feature ideas (migration 0160): a signed-in account, professional or customer, writes ideas for ProMarket and
/// sees its own with their status and the team's answer; the operator reads every idea and answers. The service
/// holds the rules; these handlers translate HTTP.
/// </summary>
public static class FeatureIdeaEndpoints
{
    /// <summary>Ideas one account may send an hour, counted before the rules so refused tries count too.</summary>
    private const int IdeasPerUserPerHour = 10;

    public static IEndpointRouteBuilder MapFeatureIdeaEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var account = endpoints.MapAccountGroup();
        account.MapGet("/me/feature-ideas", ListMineAsync).WithName("listMyFeatureIdeas").Produces<FeatureIdeaListResponse>();
        account.MapPost("/me/feature-ideas", SubmitAsync).WithName("createFeatureIdea").Produces<FeatureIdeaResponse>(StatusCodes.Status201Created);

        var platform = endpoints.MapPlatformGroup();
        platform.MapGet("/feature-ideas", ListAllAsync).WithName("platformListFeatureIdeas").Produces<OperatorFeatureIdeaListResponse>();
        platform.MapPost("/feature-ideas/{ideaId:guid}", UpdateAsync).WithName("platformUpdateFeatureIdea").Produces<OperatorFeatureIdeaResponse>();

        return endpoints;
    }

    private static async Task<IResult> ListMineAsync(HttpContext httpContext, IAccountDirectory accounts, IFeatureIdeaService ideas)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        return caller is null
            ? problem!
            : Results.Ok(new FeatureIdeaListResponse([.. (await ideas.ListMineAsync(caller, httpContext.RequestAborted)).Select(ToResponse)]));
    }

    private static async Task<IResult> SubmitAsync(
        HttpContext httpContext,
        FeatureIdeaRequest request,
        IAccountDirectory accounts,
        IFeatureIdeaService ideas,
        IClientRateLimiter limiter)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        if (caller is null)
        {
            return problem!;
        }

        await limiter.HitAsync("feature_idea.write.user", caller.UserAccountId.ToString(), IdeasPerUserPerHour, httpContext.RequestAborted);
        var idea = await ideas.SubmitAsync(
            caller,
            httpContext.Items[CorrelationIdMiddleware.ItemKey] as string ?? httpContext.TraceIdentifier,
            new FeatureIdeaSubmission(request.App, request.Kind, request.Title, request.Details),
            httpContext.RequestAborted);
        return Results.Json(ToResponse(idea), statusCode: StatusCodes.Status201Created);
    }

    private static async Task<IResult> ListAllAsync(HttpContext httpContext, string? status, IFeatureIdeaService ideas)
    {
        var list = await ideas.ListAllAsync(status, httpContext.RequestAborted);
        var counts = new FeatureIdeaCountsResponse(list.Counts["new"], list.Counts["reviewing"], list.Counts["planned"], list.Counts["done"], list.Counts["declined"]);
        return Results.Ok(new OperatorFeatureIdeaListResponse([.. list.Items.Select(ToResponse)], counts));
    }

    private static async Task<IResult> UpdateAsync(HttpContext httpContext, Guid ideaId, FeatureIdeaUpdateRequest request, IFeatureIdeaService ideas) =>
        Results.Ok(ToResponse(await ideas.UpdateAsync(OperatorRouteFilter.Current(httpContext), ideaId, request.Status, request.Response, httpContext.RequestAborted)));

    private static FeatureIdeaResponse ToResponse(FeatureIdeaView i) =>
        new(i.Id, i.App, i.Kind, i.Title, i.Details, i.Status, i.Response, i.CreatedAt, i.UpdatedAt);

    private static OperatorFeatureIdeaResponse ToResponse(OperatorFeatureIdeaView i) => new(ToResponse(i.Idea), i.AuthorName, i.AuthorContact);
}
