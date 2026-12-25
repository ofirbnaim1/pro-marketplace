using System.Globalization;
using Microsoft.AspNetCore.Mvc;
using ProMarket.Api.Tenancy;
using ProMarket.Contracts.Api.Billing;
using ProMarket.Contracts.Api.Platform;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Billing;

namespace ProMarket.Api.Endpoints;

/// <summary>
/// The business's subscription (docs/28 section 8, docs/53, task M-9): the billing page, plans, choosing a plan through
/// the provider's hosted page, cancel and resume, the payment history; the provider webhooks; the fake provider's
/// hosted page; and the operator's billing actions.
/// </summary>
public static class BillingEndpoints
{
    public static IEndpointRouteBuilder MapBillingEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var tenant = endpoints.MapTenantGroup();
        tenant.MapGet("/billing", GetAsync).RequirePermission(Permissions.BillingView).WithName("getBilling").Produces<BillingOverviewResponse>();
        tenant.MapPatch("/billing/account", UpdateAccountAsync).RequirePermission(Permissions.BillingManage).WithName("updateBillingAccount").WithMetadata(new AllowWhenSubscriptionRestrictedAttribute()).Produces<BillingOverviewResponse>();
        tenant.MapGet("/billing/plans", ListPlanChoicesAsync).RequirePermission(Permissions.BillingView).WithName("listPlanChoices").Produces<PlanChoiceListResponse>();
        // A restricted business must be able to pay, cancel and resume (docs/28 section 4).
        tenant.MapPost("/billing/plan", ChangePlanAsync).RequirePermission(Permissions.BillingManage).WithName("changePlan").WithMetadata(new AllowWhenSubscriptionRestrictedAttribute()).Produces<PlanChangeResponse>();
        tenant.MapPost("/billing/cancel", CancelAsync).RequirePermission(Permissions.BillingManage).WithName("cancelSubscription").WithMetadata(new AllowWhenSubscriptionRestrictedAttribute()).Produces<BillingOverviewResponse>();
        tenant.MapPost("/billing/resume", ResumeAsync).RequirePermission(Permissions.BillingManage).WithName("resumeSubscription").WithMetadata(new AllowWhenSubscriptionRestrictedAttribute()).Produces<BillingOverviewResponse>();
        tenant.MapGet("/billing/invoices", ListInvoicesAsync).RequirePermission(Permissions.BillingView).WithName("listInvoices").Produces<InvoiceListResponse>();
        tenant.MapGet("/billing/checkouts/{checkoutId:guid}", GetCheckoutAsync).RequirePermission(Permissions.BillingView).WithName("getCheckout").Produces<CheckoutResponse>();

        // Referrals (GROW-2): the business's code and the businesses it invited, for the owner's invite screen.
        tenant.MapGet("/billing/referrals", GetReferralsAsync).RequirePermission(Permissions.BillingView).WithName("getReferrals").Produces<ReferralOverviewResponse>();

        endpoints.MapAccountGroup().MapGet("/plans", ListPlansAsync).WithName("listPlans").Produces<PlanListResponse>();

        // Provider webhooks (docs/28 section 6.2): no token, the provider's signature instead.
        endpoints.MapPost("/api/v1/webhooks/billing/{provider}", ReceiveWebhookAsync).AllowAnonymous().WithName("receiveBillingWebhook").Produces<WebhookAckResponse>();

        // The fake provider's hosted page (D-4): the token in the path is the page's secret, as a real provider's page link.
        var anyone = endpoints.MapPublicMarketplaceGroup();
        anyone.MapGet("/fake-payments/{token}", GetFakeCheckoutAsync).AllowAnonymous().WithName("getFakeCheckout").Produces<FakeCheckoutResponse>();
        anyone.MapPost("/fake-payments/{token}", CompleteFakeCheckoutAsync).AllowAnonymous().WithName("completeFakeCheckout").Produces<CompleteFakeCheckoutResponse>();

        var platform = endpoints.MapPlatformGroup();
        platform.MapGet("/subscriptions", PlatformListAsync).WithName("platformListSubscriptions").Produces<OperatorSubscriptionListResponse>();
        platform.MapPut("/organizations/{organizationId:guid}/billing/plan", PlatformSetPlanAsync).WithName("platformSetPlan").Produces<OperatorSubscriptionResponse>();
        platform.MapPost("/organizations/{organizationId:guid}/billing/payments", PlatformRecordPaymentAsync).WithName("platformRecordPayment").Produces<OperatorSubscriptionResponse>(StatusCodes.Status201Created);
        platform.MapPost("/organizations/{organizationId:guid}/billing/credits", PlatformGrantCreditAsync).WithName("platformGrantCredit").Produces<OperatorSubscriptionResponse>(StatusCodes.Status201Created);
        platform.MapPost("/organizations/{organizationId:guid}/billing/simulate", PlatformSimulateAsync).WithName("platformSimulateBilling").Produces<OperatorSubscriptionResponse>();
        platform.MapPost("/billing/daily-job", PlatformRunJobAsync).WithName("platformRunBillingJob").Produces<BillingJobSummaryResponse>();
        return endpoints;
    }

    private static async Task<IResult> GetAsync(HttpContext httpContext, IBillingService billing) =>
        Results.Ok(ToResponse(await billing.GetAsync(TenantRouteFilter.Current(httpContext), httpContext.RequestAborted)));

    private static async Task<IResult> UpdateAccountAsync(
        HttpContext httpContext,
        UpdateBillingAccountRequest request,
        [FromHeader(Name = "If-Match")] string? ifMatch,
        IBillingService billing) =>
        Results.Ok(ToResponse(await billing.UpdateAccountAsync(
            TenantRouteFilter.Current(httpContext),
            new BillingAccountChanges(request.BillingEmail, request.LegalName, request.BusinessId),
            OrganizationEndpoints.ParseVersion(ifMatch),
            httpContext.RequestAborted)));

    private static async Task<IResult> GetReferralsAsync(HttpContext httpContext, IReferralService referrals)
    {
        var o = await referrals.GetAsync(TenantRouteFilter.Current(httpContext), httpContext.RequestAborted);
        return Results.Ok(new ReferralOverviewResponse(o.Code, [.. o.Invited.Select(i => new ReferralInviteResponse(i.BusinessName, i.Status, i.JoinedAt))], o.CreditsThisYear, o.CapPerYear));
    }

    private static async Task<IResult> ListPlanChoicesAsync(HttpContext httpContext, IBillingService billing) =>
        Results.Ok(new PlanChoiceListResponse([.. (await billing.ListPlanChoicesAsync(TenantRouteFilter.Current(httpContext), httpContext.RequestAborted))
            .Select(c => new PlanChoiceResponse(ToResponse(c.Plan), c.Current, c.Available, c.UnavailableReason, c.Change))]));

    private static async Task<IResult> ChangePlanAsync(HttpContext httpContext, ChangePlanRequest request, IBillingService billing)
    {
        var change = await billing.ChangePlanAsync(TenantRouteFilter.Current(httpContext), request.PlanKey ?? string.Empty, httpContext.RequestAborted);
        return Results.Ok(new PlanChangeResponse(change.Outcome, change.CheckoutId, change.CheckoutUrl, ToResponse(change.Billing)));
    }

    private static async Task<IResult> CancelAsync(HttpContext httpContext, IBillingService billing) =>
        Results.Ok(ToResponse(await billing.CancelAsync(TenantRouteFilter.Current(httpContext), httpContext.RequestAborted)));

    private static async Task<IResult> ResumeAsync(HttpContext httpContext, IBillingService billing) =>
        Results.Ok(ToResponse(await billing.ResumeAsync(TenantRouteFilter.Current(httpContext), httpContext.RequestAborted)));

    private static async Task<IResult> ListInvoicesAsync(HttpContext httpContext, IBillingService billing) =>
        Results.Ok(new InvoiceListResponse([.. (await billing.ListInvoicesAsync(TenantRouteFilter.Current(httpContext), httpContext.RequestAborted))
            .Select(i => new InvoiceResponse(i.Id, i.Number, i.Kind, i.Status, i.AmountMinor, i.Currency, i.PlanName, i.PeriodStart, i.PeriodEnd, i.DocumentNumber, i.DocumentUrl, i.FailureCode, i.CreatedAt))]));

    private static async Task<IResult> GetCheckoutAsync(HttpContext httpContext, Guid checkoutId, IBillingService billing)
    {
        var c = await billing.GetCheckoutAsync(TenantRouteFilter.Current(httpContext), checkoutId, httpContext.RequestAborted);
        return Results.Ok(new CheckoutResponse(c.Id, c.Status, c.PlanKey, c.PlanName, c.AmountMinor, c.Currency, c.CreatedAt, c.CompletedAt));
    }

    private static async Task<IResult> ListPlansAsync(HttpContext httpContext, IBillingService billing) =>
        Results.Ok(new PlanListResponse([.. (await billing.ListPublicPlansAsync(httpContext.RequestAborted)).Select(ToResponse)]));

    private static async Task<IResult> ReceiveWebhookAsync(HttpContext httpContext, string provider, IBillingWebhooks webhooks)
    {
        if (httpContext.Request.ContentLength is > 64 * 1024)
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "billing.webhook_invalid", "The event is too large.");
        }

        using var reader = new StreamReader(httpContext.Request.Body);
        var body = await reader.ReadToEndAsync(httpContext.RequestAborted);
        var headers = httpContext.Request.Headers.ToDictionary(h => h.Key, h => h.Value.ToString(), StringComparer.OrdinalIgnoreCase);
        var outcome = await webhooks.ReceiveAsync(provider, headers, body, httpContext.RequestAborted);
        return Results.Ok(new WebhookAckResponse(outcome.Result));
    }

    private static async Task<IResult> GetFakeCheckoutAsync(string token, IBillingWebhooks webhooks, HttpContext httpContext)
    {
        var page = await webhooks.GetFakeCheckoutAsync(token, httpContext.RequestAborted)
            ?? throw new DomainRuleViolationException(ViolationKind.NotFound, "checkout.not_found", "No such payment page.");
        return Results.Ok(new FakeCheckoutResponse(page.BusinessName, page.PlanName, page.AmountMinor, page.Currency, page.Status));
    }

    private static async Task<IResult> CompleteFakeCheckoutAsync(string token, CompleteFakeCheckoutRequest request, IBillingWebhooks webhooks, HttpContext httpContext) =>
        Results.Ok(new CompleteFakeCheckoutResponse(await webhooks.CompleteFakeCheckoutAsync(token, request.Outcome ?? string.Empty, request.DeclineRenewals ?? false, httpContext.RequestAborted)));

    private static async Task<IResult> PlatformListAsync(HttpContext httpContext, string? state, IOperatorBillingService billing) =>
        Results.Ok(new OperatorSubscriptionListResponse([.. (await billing.ListAsync(state, httpContext.RequestAborted)).Select(ToResponse)]));

    private static async Task<IResult> PlatformSetPlanAsync(HttpContext httpContext, Guid organizationId, SetPlanRequest request, IOperatorBillingService billing) =>
        Results.Ok(ToResponse(await billing.SetPlanAsync(
            OperatorRouteFilter.Current(httpContext),
            organizationId,
            request.PlanVersionId ?? throw new DomainRuleViolationException(ViolationKind.Validation, "planVersionId.invalid", "Choose a plan.", "planVersionId"),
            request.Reason ?? string.Empty,
            httpContext.RequestAborted)));

    private static async Task<IResult> PlatformRecordPaymentAsync(HttpContext httpContext, Guid organizationId, RecordPaymentRequest request, IOperatorBillingService billing)
    {
        var view = await billing.RecordPaymentAsync(
            OperatorRouteFilter.Current(httpContext), organizationId, request.AmountMinor ?? 0, request.Method ?? string.Empty, request.Reference, request.Reason ?? string.Empty, httpContext.RequestAborted);
        return Results.Created((string?)null, ToResponse(view));
    }

    private static async Task<IResult> PlatformGrantCreditAsync(HttpContext httpContext, Guid organizationId, ReasonRequest request, IOperatorBillingService billing)
    {
        var view = await billing.GrantCreditAsync(OperatorRouteFilter.Current(httpContext), organizationId, request.Reason ?? string.Empty, httpContext.RequestAborted);
        return Results.Created((string?)null, ToResponse(view));
    }

    private static async Task<IResult> PlatformSimulateAsync(HttpContext httpContext, Guid organizationId, SimulateBillingRequest request, IOperatorBillingService billing) =>
        Results.Ok(ToResponse(await billing.SimulateAsync(OperatorRouteFilter.Current(httpContext), organizationId, request.Event ?? string.Empty, httpContext.RequestAborted)));

    private static async Task<IResult> PlatformRunJobAsync(HttpContext httpContext, IOperatorBillingService billing)
    {
        var s = await billing.RunDailyJobAsync(OperatorRouteFilter.Current(httpContext), httpContext.RequestAborted);
        return Results.Ok(new BillingJobSummaryResponse(s.Renewed, s.Credited, s.Failed, s.Restricted, s.Canceled, s.GuaranteesGranted));
    }

    private static OperatorSubscriptionResponse ToResponse(OperatorSubscriptionView s) =>
        new(s.OrganizationId, s.Slug, s.BusinessName, s.PlanKey, s.PlanName, s.PriceMinor, s.State, s.TrialEndsAt, s.CurrentPeriodEnd, s.GraceEndsAt,
            s.CancelAtPeriodEnd, s.PendingPlanKey, s.Provider, s.HasPaymentMethod, s.CreditMonths, s.Listed);

    private static PlanVersionResponse ToResponse(PlanVersionView p) => new(p.Id, p.PlanKey, p.DisplayName, p.PriceMinor, p.Currency, p.Interval, p.Entitlements);

    private static BillingOverviewResponse ToResponse(BillingOverviewView b) =>
        new(
            ToResponse(b.Plan),
            b.State,
            b.Provider,
            b.TrialEndsAt,
            b.CurrentPeriodEnd,
            b.GraceEndsAt,
            b.BillingEmail,
            b.LegalName,
            b.BusinessId,
            b.CardLast4,
            b.Entitlements,
            b.Version.ToString(CultureInfo.InvariantCulture),
            b.CurrentPeriodStart,
            b.CancelAtPeriodEnd,
            b.PendingPlan is null ? null : ToResponse(b.PendingPlan),
            b.NextChargeAt,
            b.NextChargeMinor,
            b.CreditMonths,
            b.OnlinePayments);
}
