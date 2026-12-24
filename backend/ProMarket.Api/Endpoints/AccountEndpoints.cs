using System.Globalization;
using Microsoft.AspNetCore.Mvc;
using ProMarket.Api.ErrorHandling;
using ProMarket.Api.Middleware;
using ProMarket.Api.Tenancy;
using ProMarket.Contracts.Api.Account;
using ProMarket.Contracts.Api.Authorization;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Identity.Application;

namespace ProMarket.Api.Endpoints;

/// <summary>
/// The account routes of docs/26 section 8.1 that need no studio:
/// POST /api/v1/session, GET /api/v1/me and PATCH /api/v1/me; and DELETE /api/v1/me (docs/32 section 9).
/// </summary>
public static class AccountEndpoints
{
    public static IEndpointRouteBuilder MapAccountEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var account = endpoints.MapAccountGroup();

        account.MapPost("/session", StartSessionAsync)
            .WithName("startSession")
            .Produces<MeResponse>();

        account.MapGet("/me", GetMeAsync)
            .WithName("getMe")
            .Produces<MeResponse>();

        account.MapPatch("/me", UpdateMeAsync)
            .WithName("updateMe")
            .Produces<MeResponse>();

        account.MapDelete("/me", DeleteMeAsync)
            .WithName("deleteMe")
            .Produces(StatusCodes.Status204NoContent);

        return endpoints;
    }

    private static async Task<IResult> StartSessionAsync(HttpContext httpContext, IAccountService accounts, IMembershipDirectory memberships)
    {
        var signIn = SignInOf(httpContext);
        if (signIn is null)
        {
            return Unauthorized(httpContext);
        }

        var account = await accounts.StartSessionAsync(signIn, httpContext.RequestAborted);
        return Results.Ok(await MeAsync(account, memberships, httpContext.RequestAborted));
    }

    /// <summary>The one route a disabled account may still call (docs/26 section 2.4).</summary>
    private static async Task<IResult> GetMeAsync(HttpContext httpContext, IAccountService accounts, IMembershipDirectory memberships)
    {
        var signIn = SignInOf(httpContext);
        if (signIn is null)
        {
            return Unauthorized(httpContext);
        }

        var account = await accounts.FindAsync(signIn.Issuer, signIn.Subject, httpContext.RequestAborted);
        return account is null
            ? Problems.Result(httpContext, StatusCodes.Status404NotFound, "account.not_provisioned", "Start a session first.")
            : Results.Ok(await MeAsync(account, memberships, httpContext.RequestAborted));
    }

    private static async Task<IResult> UpdateMeAsync(
        HttpContext httpContext,
        UpdateMeRequest request,
        IAccountDirectory directory,
        IAccountService accounts,
        IMembershipDirectory memberships)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, directory);
        if (caller is null)
        {
            return problem!;
        }

        var account = await accounts.UpdateAsync(caller.UserAccountId, request.DisplayName, request.Locale, httpContext.RequestAborted);
        return Results.Ok(await MeAsync(account, memberships, httpContext.RequestAborted));
    }

    internal static async Task<MeResponse> MeAsync(AccountView account, IMembershipDirectory memberships, CancellationToken cancellationToken)
    {
        var studios = await memberships.ListForAccountAsync(account.Id, cancellationToken);
        return new MeResponse(
            account.Id,
            account.Email,
            account.EmailVerified,
            account.DisplayName,
            account.Locale,
            StoredValue.Of(account.Status),
            [.. studios.Select(ToResponse)],
            account.Phone,
            account.PhoneVerified);
    }

    /// <summary>`MyMembership`: also the answer to accepting an invitation or joining by link.</summary>
    internal static MyMembershipResponse ToResponse(AccountMembership m) =>
        new(
            m.MembershipId,
            StoredValue.Of(m.Role),
            [.. m.EffectiveRoles.Select(r => new RoleSummaryResponse(r.Id, r.Key, r.DisplayName, r.IsSystem))],
            [.. m.EffectivePermissions.Order(StringComparer.Ordinal)],
            m.PendingOwnershipTransfer is { } t ? new PendingOwnershipTransferResponse(t.Id, t.Direction, t.ExpiresAt) : null,
            StoredValue.Of(m.Status),
            new MyOrganizationResponse(m.OrganizationId, m.Slug, m.DisplayName, StoredValue.Of(m.OrganizationStatus), m.TimeZone),
            m.SubscriptionState,
            m.EntitlementsJson is { } json ? System.Text.Json.JsonDocument.Parse(json).RootElement.Clone() : null);

    /// <summary>
    /// A-1 and A-2: a recent sign-in, the email typed, then the database in one transaction and the Cognito user
    /// after it. A failed Cognito call is logged and the answer is still 204: the login reaches nothing any more.
    /// </summary>
    private static async Task<IResult> DeleteMeAsync(
        HttpContext httpContext,
        [FromBody] DeleteMeRequest request,
        IAccountDeletionService deletion,
        ICognitoUserDeleter cognito,
        PhoneSignInIssuers phoneIssuers,
        TimeProvider clock,
        Serilog.ILogger log)
    {
        var signIn = SignInOf(httpContext);
        if (signIn is null)
        {
            return Unauthorized(httpContext);
        }

        StepUp.Require(httpContext, clock);
        await deletion.DeleteMineAsync(signIn, request.ConfirmEmail, httpContext.RequestAborted);
        if (phoneIssuers.Issuers.Contains(signIn.Issuer))
        {
            // A phone sign-in has no user in the customer pool; its tokens die with the account row.
            return Results.NoContent();
        }

        try
        {
            await cognito.DeleteAsync(signIn.Issuer, signIn.Username, CancellationToken.None);
        }
        catch (Exception e) when (e is not OperationCanceledException)
        {
            // The account row is gone, so DELETE /me can't be retried: the Cognito `sub` (pseudonymous, never the
            // email) is what an operator needs to delete the leftover user with admin-delete-user.
            log.Warning(e, "The account is deleted but Cognito user {CognitoSubject} is not; delete it with admin-delete-user", signIn.Subject);
        }

        return Results.NoContent();
    }

    /// <summary>
    /// The sign-in behind a validated customer access token. Cognito access
    /// tokens carry `username` (what AdminGetUser takes) and `auth_time`.
    /// </summary>
    internal static SignIn? SignInOf(HttpContext httpContext)
    {
        var user = httpContext.User;
        var issuer = user.FindFirst("iss")?.Value;
        var subject = user.FindFirst("sub")?.Value;
        if (string.IsNullOrEmpty(issuer) || string.IsNullOrEmpty(subject))
        {
            return null;
        }

        DateTimeOffset? authTime = long.TryParse(user.FindFirst("auth_time")?.Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out var seconds)
            ? DateTimeOffset.FromUnixTimeSeconds(seconds)
            : null;

        return new SignIn(
            issuer,
            subject,
            user.FindFirst("username")?.Value ?? subject,
            authTime,
            httpContext.Items[CorrelationIdMiddleware.ItemKey] as string ?? httpContext.TraceIdentifier);
    }

    private static IResult Unauthorized(HttpContext httpContext) =>
        Problems.Result(httpContext, StatusCodes.Status401Unauthorized, "auth.unauthorized", "Sign in again.");
}
