using ProMarket.Api.Middleware;
using ProMarket.Api.Tenancy;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Privacy.Application;

namespace ProMarket.Api.Endpoints;

/// <summary>
/// Copies of one's data (task PRIV-1; privacy policy section 8.1, docs/legal/data-inventory.md):
/// `GET /api/v1/me/export` for any signed-in account, and `GET /organizations/{id}/business/export` for the business's
/// owner (`business.export`). Both need a sign-in within ten minutes, answer one JSON file to save, and are audited.
/// Erasure is `DELETE /api/v1/me` (AccountEndpoints).
/// </summary>
public static class PrivacyEndpoints
{
    public static IEndpointRouteBuilder MapPrivacyEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var account = endpoints.MapAccountGroup();
        account.MapGet("/me/export", ExportMeAsync)
            .WithName("exportMe")
            .Produces<object>();

        var tenant = endpoints.MapTenantGroup();
        tenant.MapGet("/business/export", ExportBusinessAsync)
            .RequirePermission(Permissions.BusinessExport)
            .WithName("exportBusiness")
            .WithMetadata(new AllowWhenSubscriptionRestrictedAttribute())
            .Produces<object>();

        return endpoints;
    }

    private static async Task<IResult> ExportMeAsync(HttpContext httpContext, IAccountDirectory directory, ICustomerDataExport export, TimeProvider clock)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, directory);
        if (caller is null)
        {
            return problem!;
        }

        StepUp.Require(httpContext, clock);
        var document = await export.ExportAsync(caller.UserAccountId, CorrelationOf(httpContext), httpContext.RequestAborted);
        return File(httpContext, document, $"promarket-my-data-{clock.GetUtcNow():yyyy-MM-dd}.json");
    }

    private static async Task<IResult> ExportBusinessAsync(HttpContext httpContext, IBusinessDataExport export, TimeProvider clock)
    {
        StepUp.Require(httpContext, clock);
        var document = await export.ExportAsync(TenantRouteFilter.Current(httpContext), httpContext.RequestAborted);
        return File(httpContext, document, $"promarket-business-data-{clock.GetUtcNow():yyyy-MM-dd}.json");
    }

    /// <summary>JSON the browser saves as a file; never cached anywhere.</summary>
    private static IResult File(HttpContext httpContext, System.Text.Json.Nodes.JsonObject document, string fileName)
    {
        httpContext.Response.Headers.ContentDisposition = $"attachment; filename=\"{fileName}\"";
        httpContext.Response.Headers.CacheControl = "no-store";
        return Results.Json(document);
    }

    private static string CorrelationOf(HttpContext httpContext) =>
        httpContext.Items[CorrelationIdMiddleware.ItemKey] as string ?? httpContext.TraceIdentifier;
}
