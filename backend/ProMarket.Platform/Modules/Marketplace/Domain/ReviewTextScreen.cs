using System.Text.RegularExpressions;

namespace ProMarket.Platform.Modules.Marketplace.Domain;

/// <summary>
/// The automatic pre-screen of a review's text (docs/55 section 6): text with a link, an e-mail address, a phone
/// number or a word from a short blocklist is held for the operator instead of being published. It holds, never
/// refuses: a false alarm costs the operator one click, a missed one costs a business its good name. Keep the list
/// short; the operator's moderation and the reports stay the real defence.
/// </summary>
public static partial class ReviewTextScreen
{
    // Hebrew and English profanity, matched as whole words after lower-casing; add a word here, no other change needed.
    private static readonly HashSet<string> Blocklist = new(StringComparer.Ordinal)
    {
        "זונה", "שרמוטה", "מניאק", "בן זונה", "חרא", "זין", "מנוול", "בן כלב",
        "fuck", "fucking", "shit", "bitch", "asshole", "bastard"
    };

    /// <summary>Null when the text may be published; otherwise why it is held: `link`, `email`, `phone` or `blocklist`.</summary>
    public static string? HoldReason(string? text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return null;
        }

        if (EmailPattern().IsMatch(text))
        {
            return "email";
        }

        if (UrlPattern().IsMatch(text))
        {
            return "link";
        }

        if (PhonePattern().IsMatch(text))
        {
            return "phone";
        }

        var lowered = text.ToLowerInvariant();
        if (WordPattern().Matches(lowered).Select(m => m.Value).Any(Blocklist.Contains))
        {
            return "blocklist";
        }

        // Two-word entries ("בן זונה") match as a phrase.
        return Blocklist.Any(entry => entry.Contains(' ') && lowered.Contains(entry, StringComparison.Ordinal)) ? "blocklist" : null;
    }

    [GeneratedRegex(@"(https?://|www\.|\b[a-z0-9-]+\.(com|co\.il|org\.il|net|org|io|me|ly)\b)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex UrlPattern();

    [GeneratedRegex(@"[\w.+-]+@[\w-]+\.[\w.-]+", RegexOptions.CultureInvariant)]
    private static partial Regex EmailPattern();

    // An Israeli mobile or landline, with or without +972, dashes or spaces: seven or more digits in a run.
    [GeneratedRegex(@"(?<!\d)(\+?972[\s-]?|0)\d{1,2}[\s-]?\d{3}[\s-]?\d{4}(?!\d)", RegexOptions.CultureInvariant)]
    private static partial Regex PhonePattern();

    [GeneratedRegex(@"[\p{L}']+", RegexOptions.CultureInvariant)]
    private static partial Regex WordPattern();
}
