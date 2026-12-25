namespace ProMarket.Platform.Modules.Billing.Providers;

/// <summary>What ProMarket asks a provider's hosted payment page for (first payment, card saved for renewals).</summary>
public sealed record CheckoutRequest(
    Guid OrganizationId,
    Guid CheckoutId,
    string BusinessName,
    string PlanKey,
    string PlanName,
    long AmountMinor,
    string Currency,
    string ReturnPath);

/// <summary>The provider's page: where to send the owner, and the provider's reference for the session.</summary>
public sealed record CheckoutPage(string ProviderSessionRef, string RedirectUrl);

/// <summary>A charge on a saved payment method (renewals and upgrades; token-based providers).</summary>
public sealed record ChargeRequest(Guid OrganizationId, string PaymentMethodRef, long AmountMinor, string Currency, string IdempotencyKey, string Description);

public sealed record ChargeResult(bool Succeeded, string? PaymentRef, string? DocumentNumber, string? DocumentUrl, string? FailureCode);

/// <summary>Normalized provider event types (docs/28 section 6.1).</summary>
public static class BillingEventTypes
{
    /// <summary>The owner paid on the hosted page; the payment method is saved.</summary>
    public const string CheckoutCompleted = "checkout.completed";

    /// <summary>The payment on the hosted page was declined.</summary>
    public const string CheckoutFailed = "checkout.failed";

    /// <summary>The owner left the hosted page without paying.</summary>
    public const string CheckoutCanceled = "checkout.canceled";

    /// <summary>A recurring charge the provider ran itself succeeded (provider-managed recurring).</summary>
    public const string PaymentSucceeded = "payment.succeeded";

    /// <summary>A recurring charge the provider ran itself failed.</summary>
    public const string PaymentFailed = "payment.failed";

    public static readonly IReadOnlySet<string> All = new HashSet<string>(StringComparer.Ordinal)
    {
        CheckoutCompleted, CheckoutFailed, CheckoutCanceled, PaymentSucceeded, PaymentFailed
    };
}

/// <summary>A verified, normalized webhook event. Only <see cref="ProviderEventId"/> and <see cref="Type"/> are always set.</summary>
public sealed record BillingEvent(
    string ProviderEventId,
    string Type,
    string? SessionRef = null,
    Guid? OrganizationId = null,
    string? CustomerRef = null,
    string? PaymentMethodRef = null,
    string? CardLast4 = null,
    long? AmountMinor = null,
    string? PaymentRef = null,
    string? DocumentNumber = null,
    string? DocumentUrl = null,
    string? FailureCode = null);

/// <summary>Why a webhook was refused; the API answers 400 and stores nothing.</summary>
public sealed class WebhookRejectedException(string reason) : Exception(reason);

/// <summary>
/// One payment provider (docs/28 section 6.1, docs/53 section 5). Card data never reaches ProMarket: the owner types
/// the card on the provider's hosted page, and ProMarket keeps the provider's references and the last four digits.
/// A redirect back from the page is never a payment; only a verified webhook is.
/// </summary>
public interface IPaymentProvider
{
    /// <summary>`fake`, `grow` or `payplus`: the stored value in billing tables.</summary>
    string Key { get; }

    /// <summary>False for a provider written but not switched on by configuration (Grow and PayPlus until D-4).</summary>
    bool Enabled { get; }

    Task<CheckoutPage> CreateCheckoutAsync(CheckoutRequest request, CancellationToken cancellationToken);

    /// <summary>Charges a saved payment method; ProMarket runs the renewal schedule (token mode).</summary>
    Task<ChargeResult> ChargeAsync(ChargeRequest request, CancellationToken cancellationToken);

    /// <summary>Stops anything the provider would charge by itself. A no-op in token mode.</summary>
    Task CancelAsync(string? providerSubscriptionRef, CancellationToken cancellationToken);

    /// <summary>Verifies the signature and normalizes the event, or throws <see cref="WebhookRejectedException"/>.</summary>
    BillingEvent ParseWebhook(IReadOnlyDictionary<string, string> headers, string body);
}
