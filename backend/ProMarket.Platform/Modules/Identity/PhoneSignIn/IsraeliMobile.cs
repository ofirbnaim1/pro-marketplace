using PhoneNumbers;
using ProMarket.Platform.BuildingBlocks.Errors;

namespace ProMarket.Platform.Modules.Identity.PhoneSignIn;

/// <summary>
/// The phone numbers phone sign-in accepts (docs/56 section 3): Israeli mobile numbers only, since the code goes by
/// WhatsApp. Input as people type it (`050-2345678`, `0502345678`, `+972 50 234 5678`, `972502345678`) becomes E.164
/// (`+972502345678`); anything else is 400 `phone.invalid`.
/// </summary>
public static class IsraeliMobile
{
    private static readonly PhoneNumberUtil Phones = PhoneNumberUtil.GetInstance();

    public static string Normalize(string? input)
    {
        var text = (input ?? string.Empty).Trim();
        if (text.Length is > 0 and <= 32)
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
                    && Phones.GetNumberType(number) == PhoneNumberType.MOBILE)
                {
                    return Phones.Format(number, PhoneNumberFormat.E164);
                }
            }
            catch (NumberParseException)
            {
                // Same answer as a number that parses but is not an Israeli mobile.
            }
        }

        throw new DomainRuleViolationException(ViolationKind.Validation, "phone.invalid", "Enter an Israeli mobile number, like 050-2345678.", "phone");
    }

    /// <summary>`+972502345678` as `050-***-4567`, for the code screen ("we sent a code to ...").</summary>
    public static string Mask(string e164)
    {
        var national = "0" + e164[4..];
        return national.Length < 7 ? national : $"{national[..3]}-***-{national[^4..]}";
    }

    /// <summary>`+972502345678` as `050-2345678`, how Israelis read their own number.</summary>
    public static string National(string e164)
    {
        var national = "0" + e164[4..];
        return national.Length == 10 ? $"{national[..3]}-{national[3..]}" : national;
    }
}
