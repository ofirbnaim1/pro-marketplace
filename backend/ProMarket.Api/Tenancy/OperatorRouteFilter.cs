using ProMarket.Api.ErrorHandling;
using ProMarket.Api.Middleware;
using System.Globalization;
using Microsoft.AspNetCore.Routing;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.PlatformAdmin;

namespace ProMarket.Api.Tenancy;

/// <summary>
/// Every `/api/v1/platform/*` route: the operator-pool token must belong to a
/// registered, active operator (docs/26 section 9), otherwise 403
/// `operator.not_registered`. Builds the <see cref="OperatorContext"/>, then (SEC-3):
/// <list type="number">
/// <item>the second factor: 403 `operator.mfa_enrollment_required` until an authenticator app is set up,
/// 403 `operator.mfa_required` until this sign-in passed it, and 403 `operator.mfa_step_up_required` for a sensitive
/// route (any change, an export) unless it did so in the last ten minutes. The `/platform/mfa/*` routes are exempt;
/// </item>
/// <item>the access log: one row per call, written before the work runs (<see cref="IOperatorAccessLog"/>).</item>
/// </list>
/// </summary>
public sealed class OperatorRouteFilter(
    IOperatorDirectory operators,
    IOperatorMfaService mfa,
    IOperatorAccessLog accessLog,
    OperatorMfaPolicy mfaPolicy) : IEndpointFilter
{
    private const string ItemKey = "ProMarket.OperatorContext";

    public static OperatorContext Current(HttpContext httpContext) =>
        httpContext.Items[ItemKey] as OperatorContext
        ?? throw new InvalidOperationException("No operator context: the endpoint is not in the platform route group.");

    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        var httpContext = context.HttpContext;
        var issuer = httpContext.User.FindFirst("iss")?.Value;
        var subject = httpContext.User.FindFirst("sub")?.Value;
        var found = string.IsNullOrEmpty(issuer) || string.IsNullOrEmpty(subject)
            ? null
            : await operators.FindActiveAsync(issuer, subject, httpContext.RequestAborted);

        if (found is not { } registered)
        {
            return Problems.Result(httpContext, StatusCodes.Status403Forbidden, "operator.not_registered", "This sign-in is not a registered ProMarket operator.");
        }

        httpContext.Items[ItemKey] = new OperatorContext(
            registered.OperatorId,
            registered.Email,
            httpContext.Items[CorrelationIdMiddleware.ItemKey] as string ?? httpContext.TraceIdentifier);
        var caller = Current(httpContext);

        var denial = await CheckSecondFactorAsync(httpContext, caller);
        await accessLog.WriteAsync(caller, DescribeCall(httpContext, denial?.Outcome ?? "allowed"), httpContext.RequestAborted);
        if (denial is not null)
        {
            return Problems.Result(httpContext, StatusCodes.Status403Forbidden, denial.Code, denial.Title);
        }

        return await next(context);
    }

    private sealed record Denial(string Outcome, string Code, string Title);

    private async Task<Denial?> CheckSecondFactorAsync(HttpContext httpContext, OperatorContext caller)
    {
        if (!mfaPolicy.Required || httpContext.Request.Path.StartsWithSegments(MfaPath, StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }

        var state = await mfa.StateAsync(caller.OperatorId, AuthTime(httpContext), httpContext.RequestAborted);
        if (!state.Enrolled)
        {
            return new Denial("mfa_enrollment_required", "operator.mfa_enrollment_required", "Set up the authenticator app to use the operator console.");
        }

        if (!state.Verified)
        {
            return new Denial("mfa_required", "operator.mfa_required", "Enter the code from your authenticator app.");
        }

        return IsSensitive(httpContext) && !state.StepUpActive
            ? new Denial("step_up_required", "operator.mfa_step_up_required", "Enter a fresh authenticator code to do this.")
            : null;
    }

    public const string MfaPath = "/api/v1/platform/mfa";

    public static long? AuthTime(HttpContext httpContext) =>
        long.TryParse(httpContext.User.FindFirst("auth_time")?.Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out var seconds) ? seconds : null;

    /// <summary>Every change, every export, and any route marked with <see cref="OperatorStepUpMetadata"/>.</summary>
    public static bool IsSensitive(HttpContext httpContext) =>
        !(HttpMethods.IsGet(httpContext.Request.Method) || HttpMethods.IsHead(httpContext.Request.Method) || HttpMethods.IsOptions(httpContext.Request.Method))
        || httpContext.Request.Path.Value?.Contains("export", StringComparison.OrdinalIgnoreCase) == true
        || httpContext.GetEndpoint()?.Metadata.GetMetadata<OperatorStepUpMetadata>() is not null;

    /// <summary>The log row for this call: route name and template, and the record's id from the route. Never the body, the query or a header.</summary>
    private static OperatorAccessEntry DescribeCall(HttpContext httpContext, string outcome)
    {
        var endpoint = httpContext.GetEndpoint();
        var action = endpoint?.Metadata.GetMetadata<IEndpointNameMetadata>()?.EndpointName ?? "unknown";
        var route = (endpoint as RouteEndpoint)?.RoutePattern.RawText ?? "unknown";
        string? targetType = null;
        Guid? targetId = null;
        foreach (var (key, value) in httpContext.Request.RouteValues)
        {
            if (key.EndsWith("Id", StringComparison.Ordinal) && Guid.TryParse(Convert.ToString(value, CultureInfo.InvariantCulture), out var id))
            {
                targetType = key[..^2];
                targetId = id;
                break;
            }
        }

        return new OperatorAccessEntry(action, httpContext.Request.Method, route, targetType, targetId, outcome);
    }
}
