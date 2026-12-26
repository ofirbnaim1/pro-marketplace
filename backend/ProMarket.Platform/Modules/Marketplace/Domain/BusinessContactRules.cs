using PhoneNumbers;
using ProMarket.Platform.BuildingBlocks.Errors;

namespace ProMarket.Platform.Modules.Marketplace.Domain;

/// <summary>
/// The business's own contact phone (task CONTACT-1, docs/52 section 6). Unlike phone sign-in (<c>IsraeliMobile</c>,
/// mobile only because a code goes by WhatsApp) a business may list a landline or a VoIP line too, so any valid Israeli
/// number is accepted. Input as people type it (`050-2345678`, `03-5551234`, `+972 50 234 5678`, `972502345678`)
/// becomes E.164 (`+972502345678`); anything else is 400 `contact.phone_invalid`.
/// </summary>
public static class BusinessContactRules
{
    private static readonly PhoneNumberUtil Phones = PhoneNumberUtil.GetInstance();

    /// <summary>The E.164 form of an Israeli number, or null for blank input (no phone).</summary>
    public static string? Phone(string? input)
    {
        var text = (input ?? string.Empty).Trim();
        if (text.Length == 0)
        {
            return null;
        }

        if (text.Length <= 32)
        {
            // "972502345678" without the plus is how people paste from WhatsApp.
            if (text.StartsWith("972", StringComparison.Ordinal) && text.Length >= 11 && text.All(char.IsAsciiDigit))
            {
                text = "+" + text;
            }

            try
            {
                var number = Phones.Parse(text, "IL");
                if (number.CountryCode == 972
                    && Phones.IsValidNumber(number)
                    && Phones.GetNumberType(number) is PhoneNumberType.MOBILE or PhoneNumberType.FIXED_LINE or PhoneNumberType.FIXED_LINE_OR_MOBILE or PhoneNumberType.VOIP)
                {
                    return Phones.Format(number, PhoneNumberFormat.E164);
                }
            }
            catch (NumberParseException)
            {
                // Same answer as a number that parses but is not one a customer can call.
            }
        }

        throw new DomainRuleViolationException(ViolationKind.Validation, "contact.phone_invalid", "Enter an Israeli phone number, like 050-2345678 or 03-5551234.", "phone");
    }

    /// <summary>The kinds of contact click the public page reports.</summary>
    public static readonly IReadOnlyList<string> ClickKinds = ["call", "whatsapp"];

    public static string ClickKind(string? kind) =>
        kind is not null && ClickKinds.Contains(kind, StringComparer.Ordinal)
            ? kind
            : throw new DomainRuleViolationException(ViolationKind.Validation, "contact.kind_invalid", "kind is call or whatsapp.", "kind");

    /// <summary>The number is required to show it on the page.</summary>
    public static void RequirePhoneToShow(string? phone, bool show)
    {
        if (show && phone is null)
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "contact.phone_required", "Enter a phone number before showing it on the page.", "phone");
        }
    }
}
