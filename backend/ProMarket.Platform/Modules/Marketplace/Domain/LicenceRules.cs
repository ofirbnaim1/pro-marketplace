using ProMarket.Platform.BuildingBlocks.Errors;

namespace ProMarket.Platform.Modules.Marketplace.Domain;

/// <summary>A licence's fields after validation.</summary>
public sealed record CleanLicence(Guid TradeId, string LicenceType, string Number, string HolderName, DateOnly ExpiresOn, Guid? PhotoMediaId);

/// <summary>
/// The rules of a trade licence and the "מורשה" badge (task TRUST-1, docs/55 section 10). A trade with
/// `marketplace.trades.licensed` requires a licence; the owner enters it, the operator approves it by hand. The badge
/// shows while the licence is approved and not past its expiry date. `LICENCE_REQUIRED_FOR_LISTING` (default on; `false`
/// or `0` turns it off) makes rule R-1 refuse to list a business that has such a trade without a valid licence: an
/// owner decision (docs/55 section 10.4).
/// </summary>
public static class LicenceRules
{
    public const string RequiredForListingSetting = "LICENCE_REQUIRED_FOR_LISTING";

    /// <summary>The owner hears about an expiring licence this many days ahead.</summary>
    public const int NoticeDays = 30;

    /// <summary>Furthest expiry accepted: licences are valid for a few years; a typo like 2099 is refused.</summary>
    public const int MaxYearsAhead = 15;

    public static bool RequiredForListing() =>
        Environment.GetEnvironmentVariable(RequiredForListingSetting) is not ("false" or "0" or "off");

    public static CleanLicence Licence(Guid? tradeId, string? licenceType, string? number, string? holderName, DateOnly? expiresOn, Guid? photoMediaId, DateOnly today)
    {
        var trade = tradeId ?? throw Invalid("licence.trade_required", "Choose the trade the licence is for.", "tradeId");
        var type = (licenceType ?? string.Empty).Trim();
        if (type.Length is < 2 or > 60)
        {
            throw Invalid("licence.type_invalid", "Write the licence type (2 to 60 characters).", "licenceType");
        }

        var cleanNumber = Number(number);
        var holder = (holderName ?? string.Empty).Trim();
        if (holder.Length is < 2 or > 80)
        {
            throw Invalid("licence.holder_invalid", "Write the licence holder's name (2 to 80 characters).", "holderName");
        }

        var expiry = expiresOn ?? throw Invalid("licence.expiry_required", "Enter the licence's expiry date.", "expiresOn");
        if (expiry < today)
        {
            throw Invalid("licence.expired", "This licence has expired. Enter a licence that is in force.", "expiresOn");
        }

        return expiry > today.AddYears(MaxYearsAhead)
            ? throw Invalid("licence.expiry_too_far", "Check the expiry date.", "expiresOn")
            : new CleanLicence(trade, type, cleanNumber, holder, expiry, photoMediaId);
    }

    /// <summary>3 to 20 letters, digits, slashes or dashes (licence numbers differ between registries).</summary>
    public static string Number(string? number)
    {
        var text = (number ?? string.Empty).Trim().Replace(" ", string.Empty, StringComparison.Ordinal);
        if (text.Length == 0)
        {
            throw Invalid("licence.number_required", "Enter the licence number.", "number");
        }

        return text.Length is >= 3 and <= 20 && text.All(c => char.IsLetterOrDigit(c) || c is '-' or '/')
            ? text
            : throw Invalid("licence.number_invalid", "Enter 3 to 20 letters or digits.", "number");
    }

    /// <summary>"•••••123": the last three characters, for the owner's own screen.</summary>
    public static string Masked(string number) => new string('•', Math.Max(0, number.Length - 3)) + number[^Math.Min(3, number.Length)..];

    /// <summary>The public badge words: "מורשה" and the licence type.</summary>
    public static string BadgeLabel(string licenceType) => $"מורשה · {licenceType}";

    private static DomainRuleViolationException Invalid(string code, string message, string field) =>
        new(ViolationKind.Validation, code, message, field);
}
