using System.Globalization;

namespace ProMarket.Platform.Modules.Identity.PhoneSignIn;

/// <summary>
/// The rules of phone sign-in (docs/56 section 3.2), as numbers in configuration (`PhoneSignIn:<name>`); a missing or
/// invalid value keeps its default.
/// </summary>
/// <remarks>
/// OPS-1 (SMS and WhatsApp pumping guard, ProMarket.Api SmsPumpingGuard): <c>SendsPerPhonePerDay</c>,
/// <c>SendsPerIpPerDay</c> and <c>DailySendBudget</c> (all sends of the UTC day, the kill switch) are daily caps;
/// <c>SendsDisabled</c> turns every send off by hand.
/// </remarks>
public sealed record PhoneSignInSettings(
    int CodeLifetimeSeconds,
    int MaxAttempts,
    int ResendCooldownSeconds,
    int SendsPerPhonePerHour,
    int SendsPerIpPerHour,
    int VerifiesPerIpPerHour,
    int SendsPerPhonePerDay,
    int WrongCodesPerPhonePerDay,
    int SendsPerIpPerDay = 40,
    int DailySendBudget = 500,
    bool SendsDisabled = false)
{
    public const int CodeLength = 6;

    public static readonly PhoneSignInSettings Defaults = new(
        CodeLifetimeSeconds: 300,
        MaxAttempts: 5,
        ResendCooldownSeconds: 60,
        SendsPerPhonePerHour: 5,
        SendsPerIpPerHour: 20,
        VerifiesPerIpPerHour: 60,
        // SEC-1 F-5 (2026-12-25): a day's ceiling per phone, on codes sent and on wrong codes across all its codes, so
        // tries spread over many addresses still stop (and stop costing WhatsApp messages).
        SendsPerPhonePerDay: 10,
        WrongCodesPerPhonePerDay: 15,
        SendsPerIpPerDay: 40,
        DailySendBudget: 500,
        SendsDisabled: false);

    public static PhoneSignInSettings From(Func<string, string?> setting) => new(
        Read(setting, nameof(CodeLifetimeSeconds), Defaults.CodeLifetimeSeconds),
        Read(setting, nameof(MaxAttempts), Defaults.MaxAttempts),
        Read(setting, nameof(ResendCooldownSeconds), Defaults.ResendCooldownSeconds),
        Read(setting, nameof(SendsPerPhonePerHour), Defaults.SendsPerPhonePerHour),
        Read(setting, nameof(SendsPerIpPerHour), Defaults.SendsPerIpPerHour),
        Read(setting, nameof(VerifiesPerIpPerHour), Defaults.VerifiesPerIpPerHour),
        Read(setting, nameof(SendsPerPhonePerDay), Defaults.SendsPerPhonePerDay),
        Read(setting, nameof(WrongCodesPerPhonePerDay), Defaults.WrongCodesPerPhonePerDay),
        Read(setting, nameof(SendsPerIpPerDay), Defaults.SendsPerIpPerDay),
        Read(setting, nameof(DailySendBudget), Defaults.DailySendBudget),
        bool.TryParse(setting($"PhoneSignIn:{nameof(SendsDisabled)}"), out var disabled) && disabled);

    private static int Read(Func<string, string?> setting, string name, int fallback) =>
        int.TryParse(setting($"PhoneSignIn:{name}"), NumberStyles.None, CultureInfo.InvariantCulture, out var value) && value > 0
            ? value
            : fallback;
}
