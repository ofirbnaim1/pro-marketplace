using ProMarket.Api.Abuse;
using ProMarket.Api.ErrorHandling;
using ProMarket.Api.Identity.PhoneSignIn;
using ProMarket.Api.Middleware;
using ProMarket.Api.Tenancy;
using ProMarket.Contracts.Api.Account;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.RateLimits;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Identity.Application;
using ProMarket.Platform.Modules.Identity.PhoneSignIn;

namespace ProMarket.Api.Endpoints;

/// <summary>
/// Phone sign-in (docs/56 section 3, M-6, decision D-2: a six-digit code by WhatsApp).
/// <list type="bullet">
///   <item>Anyone: `POST /api/v1/auth/phone/start` sends a code, `POST /api/v1/auth/phone/verify` checks it and answers
///   the session's tokens (the first right code for a new phone makes the account), `POST /api/v1/auth/phone/refresh`
///   renews the access token.</item>
///   <item>A signed-in account: `POST /api/v1/me/phone` and `POST /api/v1/me/phone/verify` add a verified phone, which
///   then signs in to the same account.</item>
/// </list>
/// None of the answers says whether a phone has an account.
/// </summary>
public static class PhoneSignInEndpoints
{
    private const int RefreshesPerIpPerHour = 240;

    public static IEndpointRouteBuilder MapPhoneSignInEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var auth = endpoints.MapGroup("/api/v1/auth/phone").AllowAnonymous();
        auth.MapPost("/start", StartAsync).RequireTurnstile().WithName("startPhoneSignIn").Produces<PhoneChallengeResponse>(StatusCodes.Status202Accepted);
        auth.MapPost("/verify", VerifyAsync).WithName("verifyPhoneSignIn").Produces<PhoneSessionResponse>();
        auth.MapPost("/refresh", RefreshAsync).WithName("refreshPhoneSession").Produces<PhoneSessionResponse>();

        var account = endpoints.MapAccountGroup();
        account.MapPost("/me/phone", StartLinkAsync).RequireTurnstile().WithName("startPhoneLink").Produces<PhoneChallengeResponse>(StatusCodes.Status202Accepted);
        account.MapPost("/me/phone/verify", VerifyLinkAsync).WithName("verifyPhoneLink").Produces<MeResponse>();
        return endpoints;
    }

    private static async Task<IResult> StartAsync(HttpContext httpContext, PhoneCodeRequest request, IPhoneSignInService phone, IPhoneSessionIssuer sessions)
    {
        RequireSessions(sessions);
        var challenge = await phone.StartAsync(request.Phone, ClientAddress.Of(httpContext), null, CorrelationId(httpContext), httpContext.RequestAborted);
        return Results.Json(ToResponse(challenge), statusCode: StatusCodes.Status202Accepted);
    }

    private static async Task<IResult> VerifyAsync(HttpContext httpContext, PhoneVerifyRequest request, IPhoneSignInService phone, IPhoneSessionIssuer sessions)
    {
        RequireSessions(sessions);
        var verified = await phone.VerifyAsync(request.ChallengeId, request.Code, ClientAddress.Of(httpContext), null, CorrelationId(httpContext), httpContext.RequestAborted);
        var session = await sessions.IssueAsync(verified.AccountId, verified.PhoneE164, httpContext.RequestAborted);
        await phone.LinkSignInAsync(verified.AccountId, session.Issuer, session.Subject, httpContext.RequestAborted);
        return Results.Ok(new PhoneSessionResponse(session.AccessToken, session.RefreshToken, session.ExpiresIn, "Bearer", verified.AccountCreated));
    }

    private static async Task<IResult> RefreshAsync(HttpContext httpContext, PhoneRefreshRequest request, IPhoneSessionIssuer sessions, IClientRateLimiter limiter)
    {
        RequireSessions(sessions);
        if (ClientAddress.Of(httpContext) is { } address)
        {
            await limiter.HitAsync("phone.refresh.ip", address, RefreshesPerIpPerHour, httpContext.RequestAborted);
        }

        var session = request.RefreshToken is { Length: > 0 and < 8192 } token
            ? await sessions.RefreshAsync(token, httpContext.RequestAborted)
            : null;
        return session is null
            ? Problems.Result(httpContext, StatusCodes.Status401Unauthorized, "auth.unauthorized", "Sign in again.")
            : Results.Ok(new PhoneSessionResponse(session.AccessToken, session.RefreshToken, session.ExpiresIn, "Bearer", false));
    }

    private static async Task<IResult> StartLinkAsync(HttpContext httpContext, PhoneCodeRequest request, IAccountDirectory directory, IPhoneSignInService phone)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, directory);
        if (caller is null)
        {
            return problem!;
        }

        var challenge = await phone.StartAsync(request.Phone, ClientAddress.Of(httpContext), caller.UserAccountId, CorrelationId(httpContext), httpContext.RequestAborted);
        return Results.Json(ToResponse(challenge), statusCode: StatusCodes.Status202Accepted);
    }

    private static async Task<IResult> VerifyLinkAsync(
        HttpContext httpContext,
        PhoneVerifyRequest request,
        IAccountDirectory directory,
        IAccountService accounts,
        IMembershipDirectory memberships,
        IPhoneSignInService phone)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, directory);
        if (caller is null)
        {
            return problem!;
        }

        await phone.VerifyAsync(request.ChallengeId, request.Code, ClientAddress.Of(httpContext), caller.UserAccountId, CorrelationId(httpContext), httpContext.RequestAborted);
        var signIn = AccountEndpoints.SignInOf(httpContext)!;
        var account = await accounts.FindAsync(signIn.Issuer, signIn.Subject, httpContext.RequestAborted)
            ?? throw new DomainRuleViolationException(ViolationKind.NotFound, "account.not_provisioned", "Start a session first.");
        return Results.Ok(await AccountEndpoints.MeAsync(account, memberships, httpContext.RequestAborted));
    }

    private static void RequireSessions(IPhoneSessionIssuer sessions)
    {
        if (sessions.Validation is null)
        {
            throw new DomainRuleViolationException(ViolationKind.ServiceUnavailable, "phone_sign_in.unavailable", "Phone sign-in is not available right now.");
        }
    }

    private static PhoneChallengeResponse ToResponse(PhoneChallengeView challenge) =>
        new(challenge.ChallengeId, challenge.MaskedPhone, challenge.Channel, challenge.ExpiresAt, challenge.ResendAfterSeconds, challenge.CodeLength);

    private static string CorrelationId(HttpContext httpContext) =>
        httpContext.Items[CorrelationIdMiddleware.ItemKey] as string ?? httpContext.TraceIdentifier;
}
