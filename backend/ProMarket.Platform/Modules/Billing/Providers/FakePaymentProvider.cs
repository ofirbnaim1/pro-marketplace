using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace ProMarket.Platform.Modules.Billing.Providers;

/// <summary>
/// A simulated payment provider for development and tests (decision D-4: build the adapter with a fake provider now).
/// Its "hosted page" is the console's `/pay/fake/{token}` screen; the outcome chosen there comes back as a signed
/// webhook, exactly as a real provider's would. Renewals charge a saved "card": one saved with the decline option
/// fails every charge, any other succeeds. No network, no card data.
/// <para>
/// The webhook secret is `PROMARKET_FAKE_PAYMENTS_SECRET` when set (tests), otherwise random per process: nobody
/// outside the process can forge an event, and nothing is stored in the repository.
/// </para>
/// </summary>
public sealed class FakePaymentProvider(byte[] secret, bool enabled = true) : IPaymentProvider
{
    public const string ProviderKey = "fake";
    public const string SignatureHeader = "X-Fake-Signature";
    public const string DeclinePrefix = "fake_pm_decline_";
    public const string ApprovePrefix = "fake_pm_ok_";

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public string Key => ProviderKey;

    public bool Enabled => enabled;

    public static FakePaymentProvider FromConfiguration(Func<string, string?> configuration, bool enabled) =>
        new(configuration("PROMARKET_FAKE_PAYMENTS_SECRET") is { Length: >= 16 } configured
            ? Encoding.UTF8.GetBytes(configured)
            : RandomNumberGenerator.GetBytes(32), enabled);

    public Task<CheckoutPage> CreateCheckoutAsync(CheckoutRequest request, CancellationToken cancellationToken)
    {
        var token = Base64Url(RandomNumberGenerator.GetBytes(24));
        return Task.FromResult(new CheckoutPage(token, $"/pay/fake/{token}"));
    }

    public Task<ChargeResult> ChargeAsync(ChargeRequest request, CancellationToken cancellationToken)
    {
        if (request.PaymentMethodRef.StartsWith(DeclinePrefix, StringComparison.Ordinal))
        {
            return Task.FromResult(new ChargeResult(false, null, null, null, "card_declined"));
        }

        var payment = $"fake_pay_{Base64Url(RandomNumberGenerator.GetBytes(9))}";
        return Task.FromResult(new ChargeResult(true, payment, DocumentNumber(), null, null));
    }

    public Task CancelAsync(string? providerSubscriptionRef, CancellationToken cancellationToken) => Task.CompletedTask;

    /// <summary>The event the fake page (or a test) sends, with its signature header value.</summary>
    public (string Body, string Signature) Sign(FakeWebhookPayload payload)
    {
        var body = JsonSerializer.Serialize(payload, Json);
        return (body, Signature(body));
    }

    /// <summary>The outcome of the fake hosted page as a signed webhook body.</summary>
    public (string Body, string Signature) CheckoutOutcome(string sessionRef, string outcome, bool declineRenewals, long amountMinor)
    {
        var type = outcome switch
        {
            "succeeded" => BillingEventTypes.CheckoutCompleted,
            "failed" => BillingEventTypes.CheckoutFailed,
            _ => BillingEventTypes.CheckoutCanceled
        };
        var paid = type == BillingEventTypes.CheckoutCompleted;
        var method = declineRenewals ? DeclinePrefix : ApprovePrefix;
        return Sign(new FakeWebhookPayload(
            $"evt_{Base64Url(RandomNumberGenerator.GetBytes(12))}",
            type,
            sessionRef,
            null,
            paid ? $"fake_cus_{Base64Url(RandomNumberGenerator.GetBytes(9))}" : null,
            paid ? method + Base64Url(RandomNumberGenerator.GetBytes(9)) : null,
            paid ? CardLast4(declineRenewals) : null,
            amountMinor,
            paid ? $"fake_pay_{Base64Url(RandomNumberGenerator.GetBytes(9))}" : null,
            paid ? DocumentNumber() : null,
            type == BillingEventTypes.CheckoutFailed ? "card_declined" : null));
    }

    public BillingEvent ParseWebhook(IReadOnlyDictionary<string, string> headers, string body)
    {
        if (!headers.TryGetValue(SignatureHeader, out var signature) || string.IsNullOrEmpty(signature))
        {
            throw new WebhookRejectedException("signature.missing");
        }

        var expected = Encoding.ASCII.GetBytes(Signature(body));
        var given = Encoding.ASCII.GetBytes(signature.Trim());
        if (!CryptographicOperations.FixedTimeEquals(expected, given))
        {
            throw new WebhookRejectedException("signature.invalid");
        }

        FakeWebhookPayload? payload;
        try
        {
            payload = JsonSerializer.Deserialize<FakeWebhookPayload>(body, Json);
        }
        catch (JsonException)
        {
            throw new WebhookRejectedException("body.invalid");
        }

        if (payload is null || string.IsNullOrWhiteSpace(payload.Id) || payload.Id.Length > 200 || !BillingEventTypes.All.Contains(payload.Type ?? string.Empty))
        {
            throw new WebhookRejectedException("body.invalid");
        }

        return new BillingEvent(
            payload.Id,
            payload.Type!,
            payload.SessionRef,
            payload.OrganizationId,
            payload.CustomerRef,
            payload.PaymentMethodRef,
            payload.CardLast4,
            payload.AmountMinor,
            payload.PaymentRef,
            payload.DocumentNumber,
            null,
            payload.FailureCode);
    }

    private string Signature(string body) =>
        Convert.ToHexStringLower(HMACSHA256.HashData(secret, Encoding.UTF8.GetBytes(body)));

    private static string CardLast4(bool declineRenewals) => declineRenewals ? "0002" : "4242";

    private static string DocumentNumber() =>
        "FAKE-" + RandomNumberGenerator.GetInt32(100000, 999999).ToString(CultureInfo.InvariantCulture);

    private static string Base64Url(byte[] bytes) =>
        Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
}

/// <summary>The fake provider's webhook body. Real providers have their own shapes, normalized by their adapter.</summary>
public sealed record FakeWebhookPayload(
    string Id,
    string? Type,
    string? SessionRef = null,
    Guid? OrganizationId = null,
    string? CustomerRef = null,
    string? PaymentMethodRef = null,
    string? CardLast4 = null,
    long? AmountMinor = null,
    string? PaymentRef = null,
    string? DocumentNumber = null,
    string? FailureCode = null);
