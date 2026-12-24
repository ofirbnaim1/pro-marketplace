namespace ProMarket.Platform.Modules.Identity.PhoneSignIn;

/// <summary>One sign-in code to deliver. <see cref="Code"/> is the only place the plain code exists after it is made.</summary>
public sealed record OneTimeCodeMessage(string PhoneE164, string Code, DateTimeOffset ExpiresAt, string Locale);

/// <summary>
/// Delivers phone sign-in codes (docs/56 section 3.3). Implementations: WhatsApp Cloud API (real, billable, off
/// unless the owner approves), the local logger (development and tests only) and a disabled one that refuses.
/// </summary>
public interface IOneTimeCodeSender
{
    /// <summary>Stored with the challenge and shown to the person ("we sent a code by WhatsApp"): `whatsapp`, `local`.</summary>
    string Channel { get; }

    /// <summary>False when the sender has no configuration: start answers 503 `phone_sign_in.unavailable`.</summary>
    bool IsAvailable { get; }

    /// <summary>Throws <see cref="OneTimeCodeDeliveryException"/> when the provider refused or failed.</summary>
    Task SendAsync(OneTimeCodeMessage message, CancellationToken cancellationToken);
}

public sealed class OneTimeCodeDeliveryException : Exception
{
    public OneTimeCodeDeliveryException()
    {
    }

    public OneTimeCodeDeliveryException(string message)
        : base(message)
    {
    }

    public OneTimeCodeDeliveryException(string message, Exception innerException)
        : base(message, innerException)
    {
    }
}

/// <summary>The sender when phone sign-in is off (`PHONE_CODE_SENDER` unset or `none`).</summary>
public sealed class DisabledCodeSender : IOneTimeCodeSender
{
    public string Channel => "none";

    public bool IsAvailable => false;

    public Task SendAsync(OneTimeCodeMessage message, CancellationToken cancellationToken) =>
        throw new OneTimeCodeDeliveryException("Phone sign-in is not enabled in this environment.");
}
