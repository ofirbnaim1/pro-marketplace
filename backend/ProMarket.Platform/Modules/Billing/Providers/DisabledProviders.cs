using ProMarket.Platform.BuildingBlocks.Errors;

namespace ProMarket.Platform.Modules.Billing.Providers;

/// <summary>
/// Grow (Meshulam) "Light API": payment pages, saved tokens, recurring charges and webhooks, server-side only
/// (docs/53 section 5). Written as the interface's shape only until decision D-4 picks the provider; it is never
/// enabled by configuration, holds no secret and makes no call.
/// </summary>
public sealed class GrowPaymentProvider : IPaymentProvider
{
    public string Key => "grow";

    public bool Enabled => false;

    // To build at D-4: create a payment page (createPaymentProcess) with the page code and user id from SSM
    // /promarket/<env>/payments/grow/*, saveCardToken=1, and the notify URL /api/v1/webhooks/billing/grow.
    public Task<CheckoutPage> CreateCheckoutAsync(CheckoutRequest request, CancellationToken cancellationToken) => throw Unavailable();

    // To build at D-4: charge the saved token (createTransactionWithToken); map Grow's status codes to ChargeResult.
    public Task<ChargeResult> ChargeAsync(ChargeRequest request, CancellationToken cancellationToken) => throw Unavailable();

    // Token mode: ProMarket runs renewals, so there is nothing to cancel at Grow.
    public Task CancelAsync(string? providerSubscriptionRef, CancellationToken cancellationToken) => Task.CompletedTask;

    // To build at D-4: Grow's callback is unsigned: confirm every event with approveTransaction / getPaymentProcessInfo
    // (server to server) before normalizing it (docs/28 section 13).
    public BillingEvent ParseWebhook(IReadOnlyDictionary<string, string> headers, string body) => throw new WebhookRejectedException("provider.disabled");

    private static DomainRuleViolationException Unavailable() =>
        new(ViolationKind.ServiceUnavailable, "billing.provider_unavailable", "Online payment is not available yet.");
}

/// <summary>
/// PayPlus: recurring payments with automatic retries (docs/53 section 5). Shape only until decision D-4: never
/// enabled, no secret, no call.
/// </summary>
public sealed class PayPlusPaymentProvider : IPaymentProvider
{
    public string Key => "payplus";

    public bool Enabled => false;

    // To build at D-4: PaymentPages/generateLink with the api key and secret key from SSM /promarket/<env>/payments/payplus/*,
    // create_token=true, refURL_callback = /api/v1/webhooks/billing/payplus.
    public Task<CheckoutPage> CreateCheckoutAsync(CheckoutRequest request, CancellationToken cancellationToken) => throw Unavailable();

    // To build at D-4: Transactions/Charge with the saved token, or let PayPlus run RecurringPayments and only listen.
    public Task<ChargeResult> ChargeAsync(ChargeRequest request, CancellationToken cancellationToken) => throw Unavailable();

    // To build at D-4: RecurringPayments/DeleteRecurring when PayPlus owns the recurring schedule.
    public Task CancelAsync(string? providerSubscriptionRef, CancellationToken cancellationToken) => Task.CompletedTask;

    // To build at D-4: verify the `hash` header (HMAC-SHA256 of the body with the secret key) and normalize.
    public BillingEvent ParseWebhook(IReadOnlyDictionary<string, string> headers, string body) => throw new WebhookRejectedException("provider.disabled");

    private static DomainRuleViolationException Unavailable() =>
        new(ViolationKind.ServiceUnavailable, "billing.provider_unavailable", "Online payment is not available yet.");
}

/// <summary>
/// The configured providers. `PROMARKET_PAYMENT_PROVIDER` names the active one: `fake` (the default locally, on dev
/// and in tests), `manual` (no online payment; an operator records payments, the default anywhere else), and
/// `grow` / `payplus` only once their adapters are finished and enabled (D-4).
/// </summary>
public sealed class PaymentProviders
{
    public PaymentProviders(IEnumerable<IPaymentProvider> providers, string active)
    {
        All = providers.ToDictionary(p => p.Key, StringComparer.Ordinal);
        Active = All.TryGetValue(active, out var provider) && provider.Enabled ? provider : null;
    }

    public IReadOnlyDictionary<string, IPaymentProvider> All { get; }

    /// <summary>The provider for new checkouts and renewals, or null when payments are manual.</summary>
    public IPaymentProvider? Active { get; }

    /// <summary>The enabled provider with this key, for its webhooks and for renewing what it saved.</summary>
    public IPaymentProvider? Find(string key) => All.TryGetValue(key, out var p) && p.Enabled ? p : null;

    public FakePaymentProvider? Fake => Find(FakePaymentProvider.ProviderKey) as FakePaymentProvider;

    public static PaymentProviders FromConfiguration(Func<string, string?> configuration)
    {
        var environment = configuration("PROMARKET_ENVIRONMENT");
        var onLambda = configuration("AWS_LAMBDA_FUNCTION_NAME") is { Length: > 0 };
        var development = environment is "local" or "dev" or "test" || (environment is null or "" && !onLambda);
        var fallback = development ? FakePaymentProvider.ProviderKey : "manual";
        var active = configuration("PROMARKET_PAYMENT_PROVIDER") is { Length: > 0 } configured ? configured : fallback;
        if (active == FakePaymentProvider.ProviderKey && !development)
        {
            // The fake provider's hosted page is anonymous: whoever holds a checkout link marks it paid (SEC-1, F-2).
            // Staging and production take manual payments until a real provider is enabled (D-4).
            throw new InvalidOperationException(
                "PROMARKET_PAYMENT_PROVIDER=fake is for local development, dev and tests only; it must never be set in staging or production.");
        }

        var fake = FakePaymentProvider.FromConfiguration(configuration, enabled: active == FakePaymentProvider.ProviderKey);
        return new PaymentProviders([fake, new GrowPaymentProvider(), new PayPlusPaymentProvider()], active);
    }
}
