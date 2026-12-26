using Microsoft.AspNetCore.Mvc;
using ProMarket.Api.Tenancy;
using ProMarket.Contracts.Api.Platform;
using ProMarket.Platform.Modules.PlatformAdmin;

namespace ProMarket.Api.Endpoints;

/// <summary>
/// The operator's second factor and the access log (SEC-3). `/platform/mfa/*` is the one part of the operator console
/// that works before the sign-in has passed the second factor; everything else waits for it (OperatorRouteFilter).
/// </summary>
public static class OperatorMfaEndpoints
{
    public static IEndpointRouteBuilder MapOperatorMfaEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var platform = endpoints.MapPlatformGroup();
        platform.MapGet("/mfa", StatusAsync).WithName("platformGetMfa").Produces<OperatorMfaStatusResponse>();
        platform.MapPost("/mfa/enrollment", BeginAsync).WithName("platformBeginMfaEnrollment").Produces<OperatorMfaEnrollmentResponse>();
        platform.MapPost("/mfa/enrollment/confirm", ConfirmAsync).WithName("platformConfirmMfaEnrollment").Produces<OperatorRecoveryCodesResponse>();
        platform.MapPost("/mfa/verify", VerifyAsync).WithName("platformVerifyMfa").Produces<OperatorMfaStatusResponse>();
        platform.MapPost("/mfa/recovery-codes", RegenerateAsync).WithName("platformRegenerateRecoveryCodes").Produces<OperatorRecoveryCodesResponse>();
        platform.MapGet("/access-log", AccessLogAsync).WithName("platformListAccessLog").Produces<OperatorAccessLogPageResponse>().RequireOperatorStepUp();
        return endpoints;
    }

    private static async Task<IResult> StatusAsync(HttpContext httpContext, IOperatorMfaService mfa, OperatorMfaPolicy policy)
    {
        var caller = OperatorRouteFilter.Current(httpContext);
        return Results.Ok(ToResponse(policy, await mfa.StateAsync(caller.OperatorId, OperatorRouteFilter.AuthTime(httpContext), httpContext.RequestAborted)));
    }

    private static async Task<IResult> BeginAsync(HttpContext httpContext, IOperatorMfaService mfa)
    {
        var enrollment = await mfa.BeginEnrollmentAsync(OperatorRouteFilter.Current(httpContext), OperatorRouteFilter.AuthTime(httpContext), httpContext.RequestAborted);
        return Results.Ok(new OperatorMfaEnrollmentResponse(enrollment.Secret, enrollment.ProvisioningUri));
    }

    private static async Task<IResult> ConfirmAsync(HttpContext httpContext, [FromBody] OperatorMfaCodeRequest request, IOperatorMfaService mfa) =>
        Results.Ok(new OperatorRecoveryCodesResponse(
            await mfa.ConfirmEnrollmentAsync(OperatorRouteFilter.Current(httpContext), OperatorRouteFilter.AuthTime(httpContext), request.Code, httpContext.RequestAborted)));

    private static async Task<IResult> VerifyAsync(HttpContext httpContext, [FromBody] OperatorMfaCodeRequest request, IOperatorMfaService mfa, OperatorMfaPolicy policy) =>
        Results.Ok(ToResponse(policy, await mfa.VerifyAsync(OperatorRouteFilter.Current(httpContext), OperatorRouteFilter.AuthTime(httpContext), request.Code, httpContext.RequestAborted)));

    private static async Task<IResult> RegenerateAsync(HttpContext httpContext, IOperatorMfaService mfa) =>
        Results.Ok(new OperatorRecoveryCodesResponse(
            await mfa.RegenerateRecoveryCodesAsync(OperatorRouteFilter.Current(httpContext), OperatorRouteFilter.AuthTime(httpContext), httpContext.RequestAborted)));

    private static async Task<IResult> AccessLogAsync(HttpContext httpContext, Guid? before, Guid? targetId, int? limit, IOperatorAccessLog log)
    {
        var page = await log.ListAsync(before, targetId, limit ?? 50, httpContext.RequestAborted);
        return Results.Ok(new OperatorAccessLogPageResponse(
            [.. page.Items.Select(i => new OperatorAccessLogEntryResponse(i.Id, i.OccurredAt, i.OperatorEmail, i.Action, i.Method, i.Route, i.TargetType, i.TargetId, i.Outcome))],
            page.NextBefore));
    }

    private static OperatorMfaStatusResponse ToResponse(OperatorMfaPolicy policy, OperatorMfaState s) =>
        new(policy.Required, s.Enrolled, s.Verified, s.StepUpActive, s.RecoveryCodesLeft);
}
