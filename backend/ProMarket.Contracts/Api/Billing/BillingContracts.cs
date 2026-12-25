using System.Text.Json;

namespace ProMarket.Contracts.Api.Billing;

/// <summary>`PlanVersion` in contracts/openapi/promarket-api.v1.yaml (docs/28).</summary>
public sealed record PlanVersionResponse(
    Guid Id,
    string PlanKey,
    string DisplayName,
    long PriceMinor,
    string Currency,
    string Interval,
    IReadOnlyDictionary<string, JsonElement> Entitlements);

public sealed record PlanListResponse(IReadOnlyList<PlanVersionResponse> Items);

/// <summary>`BillingOverview`: the studio's plan, subscription state, billing details and entitlements.</summary>
public sealed record BillingOverviewResponse(
    PlanVersionResponse Plan,
    string State,
    string Provider,
    DateTimeOffset? TrialEndsAt,
    DateTimeOffset? CurrentPeriodEnd,
    DateTimeOffset? GraceEndsAt,
    string? BillingEmail,
    string? LegalName,
    string? BusinessId,
    string? CardLast4,
    IReadOnlyDictionary<string, JsonElement> Entitlements,
    string Version,
    DateTimeOffset? CurrentPeriodStart,
    bool CancelAtPeriodEnd,
    PlanVersionResponse? PendingPlan,
    DateTimeOffset? NextChargeAt,
    long? NextChargeMinor,
    int CreditMonths,
    bool OnlinePayments);

public sealed record UpdateBillingAccountRequest(string? BillingEmail, string? LegalName, string? BusinessId);

/// <summary>`PlanChoice`: a sold plan as this business may choose it now (docs/53 section 2).</summary>
public sealed record PlanChoiceResponse(PlanVersionResponse Plan, bool Current, bool Available, string? UnavailableReason, string Change);

public sealed record PlanChoiceListResponse(IReadOnlyList<PlanChoiceResponse> Items);

public sealed record ChangePlanRequest(string? PlanKey);

/// <summary>`PlanChange`: `checkout` (open <see cref="CheckoutUrl"/>), `upgraded`, `scheduled` or `unchanged`.</summary>
public sealed record PlanChangeResponse(string Outcome, Guid? CheckoutId, string? CheckoutUrl, BillingOverviewResponse Billing);

public sealed record InvoiceResponse(
    Guid Id,
    long Number,
    string Kind,
    string Status,
    long AmountMinor,
    string Currency,
    string PlanName,
    DateTimeOffset? PeriodStart,
    DateTimeOffset? PeriodEnd,
    string? DocumentNumber,
    string? DocumentUrl,
    string? FailureCode,
    DateTimeOffset CreatedAt);

public sealed record InvoiceListResponse(IReadOnlyList<InvoiceResponse> Items);

public sealed record CheckoutResponse(Guid Id, string Status, string PlanKey, string PlanName, long AmountMinor, string Currency, DateTimeOffset CreatedAt, DateTimeOffset? CompletedAt);

/// <summary>The fake provider's hosted page (development and tests only, decision D-4).</summary>
public sealed record FakeCheckoutResponse(string BusinessName, string PlanName, long AmountMinor, string Currency, string Status);

public sealed record CompleteFakeCheckoutRequest(string? Outcome, bool? DeclineRenewals);

public sealed record CompleteFakeCheckoutResponse(string ReturnUrl);

public sealed record WebhookAckResponse(string Result);

/// <summary>`OperatorSubscription`: one business's subscription in the operator console. No personal data.</summary>
public sealed record OperatorSubscriptionResponse(
    Guid OrganizationId,
    string Slug,
    string BusinessName,
    string PlanKey,
    string PlanName,
    long PriceMinor,
    string State,
    DateTimeOffset? TrialEndsAt,
    DateTimeOffset? CurrentPeriodEnd,
    DateTimeOffset? GraceEndsAt,
    bool CancelAtPeriodEnd,
    string? PendingPlanKey,
    string Provider,
    bool HasPaymentMethod,
    int CreditMonths,
    bool Listed);

public sealed record OperatorSubscriptionListResponse(IReadOnlyList<OperatorSubscriptionResponse> Items);

public sealed record SetPlanRequest(Guid? PlanVersionId, string? Reason);

public sealed record RecordPaymentRequest(long? AmountMinor, string? Method, string? Reference, string? Reason);

public sealed record SimulateBillingRequest(string? Event);

public sealed record BillingJobSummaryResponse(int Renewed, int Credited, int Failed, int Restricted, int Canceled, int GuaranteesGranted);
