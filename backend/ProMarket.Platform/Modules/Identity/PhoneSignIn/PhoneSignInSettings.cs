using System.Globalization;

namespace ProMarket.Platform.Modules.Identity.PhoneSignIn;

/// <summary>
/// The rules of phone sign-in (docs/56 section 3.2), as numbers in configuration (`PhoneSignIn:<name>`); a missing or
/// invalid value keeps its default.
/// </summary>
public sealed record PhoneSignInSettings(
    int CodeLifetimeSeconds,
    int MaxAttempts,
    int ResendCooldownSeconds,
    int SendsPerPhonePerHour,
    int SendsPerIpPerHour,
    int VerifiesPerIpPerHour)
{
    public const int CodeLength = 6;

    public static readonly PhoneSignInSettings Defaults = new(
        CodeLifetimeSeconds: 300,
        MaxAttempts: 5,
        ResendCooldownSeconds: 60,
        SendsPerPhonePerHour: 5,
        SendsPerIpPerHour: 20,
        VerifiesPerIpPerHour: 60);

    public static PhoneSignInSettings From(Func<string, string?> setting) => new(
        Read(setting, nameof(CodeLifetimeSeconds), Defaults.CodeLifetimeSeconds),
        Read(setting, nameof(MaxAttempts), Defaults.MaxAttempts),
        Read(setting, nameof(ResendCooldownSeconds), Defaults.ResendCooldownSeconds),
        Read(setting, nameof(SendsPerPhonePerHour), Defaults.SendsPerPhonePerHour),
        Read(setting, nameof(SendsPerIpPerHour), Defaults.SendsPerIpPerHour),
        Read(setting, nameof(VerifiesPerIpPerHour), Defaults.VerifiesPerIpPerHour));

    private static int Read(Func<string, string?> setting, string name, int fallback) =>
        int.TryParse(setting($"PhoneSignIn:{name}"), NumberStyles.None, CultureInfo.InvariantCulture, out var value) && value > 0
            ? value
            : fallback;
}
