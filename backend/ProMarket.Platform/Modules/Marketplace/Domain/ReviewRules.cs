using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using ProMarket.Platform.BuildingBlocks.Errors;

namespace ProMarket.Platform.Modules.Marketplace.Domain;

/// <summary>The four scores of a review, each 1 to 5 (docs/55 section 2).</summary>
public sealed record ReviewScores(int Quality, int Price, int Time, int Attitude)
{
    /// <summary>The overall score: the mean of the four parameters (docs/55 section 4), to two decimals.</summary>
    public decimal Overall => Math.Round((Quality + Price + Time + Attitude) / 4m, 2);
}

/// <summary>Why a review is reported (docs/55 section 6).</summary>
public static class ReportReasons
{
    public const string Abuse = "abuse";
    public const string NotACustomer = "not_a_customer";
    public const string PersonalData = "personal_data";
    public const string Other = "other";

    public static readonly IReadOnlySet<string> All = new HashSet<string>(StringComparer.Ordinal) { Abuse, NotACustomer, PersonalData, Other };
}

/// <summary>
/// The rules of reviews, review requests and verification numbers (docs/51 rules R-3 to R-5, docs/55), checked before
/// any database work. Each broken rule is 400 with a stable code and the request field at fault; the tables' CHECK
/// constraints hold the same limits.
/// </summary>
public static class ReviewRules
{
    public const int MaxTextLength = 2000;
    public const int MaxReplyLength = 1000;
    public const int MaxNoteLength = 500;
    public const int MaxLabelLength = 40;

    /// <summary>Rule R-4: one review per customer per business per 90 days.</summary>
    public static readonly TimeSpan ReviewInterval = TimeSpan.FromDays(90);

    /// <summary>A review link works for 30 days.</summary>
    public static readonly TimeSpan RequestLifetime = TimeSpan.FromDays(30);

    /// <summary>Review requests a business may send in <see cref="RequestWindow"/> (docs/51 section 2.2: up to 20 past customers).</summary>
    public const int MaxRequestsPerWindow = 20;

    public static readonly TimeSpan RequestWindow = TimeSpan.FromDays(30);

    public static ReviewScores Scores(int? quality, int? price, int? time, int? attitude) =>
        new(Score(quality, "scoreQuality"), Score(price, "scorePrice"), Score(time, "scoreTime"), Score(attitude, "scoreAttitude"));

    public static string? Text(string? text) => Optional(text, MaxTextLength, "review.text_too_long", "text");

    public static string Reply(string? text) =>
        Optional(text, MaxReplyLength, "review.reply_too_long", "text")
        ?? throw new DomainRuleViolationException(ViolationKind.Validation, "review.reply_required", "Write the reply.", "text");

    public static string? Note(string? text) => Optional(text, MaxNoteLength, "review.note_too_long", "note");

    public static string Reason(string? reason) =>
        reason is not null && ReportReasons.All.Contains(reason)
            ? reason
            : throw new DomainRuleViolationException(ViolationKind.Validation, "review.reason_invalid", "Choose a reason from the list.", "reason");

    public static string? Label(string? label) => Optional(label, MaxLabelLength, "review_request.label_too_long", "customerName");

    /// <summary>
    /// The writer as the public sees them: the first name and the initial of the last word, "דנה כ׳"; a single word
    /// stays as it is. Null when the account has no name.
    /// </summary>
    public static string? PublicName(string? displayName)
    {
        var words = (displayName ?? string.Empty).Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        if (words.Length == 0)
        {
            return null;
        }

        var first = words[0].Length > 40 ? words[0][..40] : words[0];
        if (words.Length == 1)
        {
            return first;
        }

        var initial = StringInfo.GetNextTextElement(words[^1], 0);
        return $"{first} {initial}׳";
    }

    /// <summary>
    /// An Israeli phone number in E.164: "050-300-1234", "0503001234", "+972 50 300 1234" and "972503001234" are all
    /// +972503001234. Anything else is 400 `phone.invalid`.
    /// </summary>
    public static string Phone(string? phone, string field = "phone")
    {
        var digits = new StringBuilder();
        foreach (var c in phone ?? string.Empty)
        {
            if (char.IsAsciiDigit(c))
            {
                digits.Append(c);
            }
            else if (c is not (' ' or '-' or '(' or ')' or '+' or '.'))
            {
                throw InvalidPhone(field);
            }
        }

        var number = digits.ToString();
        if (number.StartsWith("972", StringComparison.Ordinal))
        {
            number = number[3..];
        }
        else if (number.StartsWith('0'))
        {
            number = number[1..];
        }

        // Mobile 5X-XXXXXXX (9 digits) or a landline 2/3/4/8/9-XXXXXXX and 7X (8 or 9 digits) after the leading 0.
        return number.Length is 8 or 9 && number[0] is not ('0' or '1')
            ? $"+972{number}"
            : throw InvalidPhone(field);
    }

    /// <summary>The phone kept for a request: HMAC-SHA256 keyed by the business, so one business's hashes match only its own.</summary>
    public static byte[] PhoneHash(Guid organizationId, string e164) =>
        HMACSHA256.HashData(organizationId.ToByteArray(), Encoding.UTF8.GetBytes(e164));

    public static string LastFour(string e164) => e164[^4..];

    /// <summary>A business registration number (osek patur, osek murshe or company): 8 or 9 digits with a valid check digit.</summary>
    public static string RegistrationNumber(string? number)
    {
        var digits = Digits(number, 8, 9, "verification.registration_invalid", "registrationNumber")
            ?? throw new DomainRuleViolationException(ViolationKind.Validation, "verification.registration_required", "Enter the business registration number.", "registrationNumber");

        // A typing mistake is refused here, before the number reaches the operator's queue.
        return IsraeliIdNumber.IsValid(digits)
            ? digits
            : throw new DomainRuleViolationException(ViolationKind.Validation, "verification.registration_check_digit", "The registration number's check digit is wrong; check it and try again.", "registrationNumber");
    }

    /// <summary>A trade licence number: 4 to 12 digits; required only for a licensed trade.</summary>
    public static string? LicenceNumber(string? number) => Digits(number, 4, 12, "verification.licence_invalid", "licenceNumber");

    /// <summary>"•••••123": the last three digits, for the owner's own screen.</summary>
    public static string Masked(string number) => new string('•', Math.Max(0, number.Length - 3)) + number[^3..];

    private static string? Digits(string? number, int min, int max, string code, string field)
    {
        var text = (number ?? string.Empty).Replace("-", string.Empty, StringComparison.Ordinal).Replace(" ", string.Empty, StringComparison.Ordinal);
        if (text.Length == 0)
        {
            return null;
        }

        return text.Length >= min && text.Length <= max && text.All(char.IsAsciiDigit)
            ? text
            : throw new DomainRuleViolationException(ViolationKind.Validation, code, $"Enter {min} to {max} digits.", field);
    }

    private static int Score(int? score, string field) =>
        score is >= 1 and <= 5
            ? score.Value
            : throw new DomainRuleViolationException(ViolationKind.Validation, "review.score_invalid", "Each score is 1 to 5.", field);

    private static string? Optional(string? text, int max, string code, string field)
    {
        var trimmed = text?.Trim();
        if (string.IsNullOrEmpty(trimmed))
        {
            return null;
        }

        return trimmed.Length > max
            ? throw new DomainRuleViolationException(ViolationKind.Validation, code, $"Up to {max} characters.", field)
            : trimmed;
    }

    private static DomainRuleViolationException InvalidPhone(string field) =>
        new(ViolationKind.Validation, "phone.invalid", "Enter an Israeli phone number.", field);
}
