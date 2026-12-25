using System.Security.Cryptography;
using System.Text.RegularExpressions;

namespace ProMarket.Platform.Modules.Billing.Domain;

/// <summary>The status of one referral, in the order it moves (migration 0180).</summary>
public static class ReferralStates
{
    /// <summary>The invited business opened its page with the code and has not paid yet.</summary>
    public const string Joined = "joined";

    /// <summary>The invited business paid its first month, but the referrer was already at its yearly cap: no credit.</summary>
    public const string Paid = "paid";

    /// <summary>The invited business paid and the referrer got its free month.</summary>
    public const string Credited = "credited";
}

/// <summary>
/// The referral program's pure rules (docs/53 section 8, GROW-2): the code, who may not refer whom, and the cap.
/// A professional invites a professional; when the invited business pays its first month, the referrer gets a free
/// month (and the invited business one too), at most <see cref="CapPerYear"/> a year for the referrer.
/// </summary>
public static partial class ReferralRules
{
    /// <summary>The most referral credits one business can earn in <see cref="CapWindow"/>.</summary>
    public const int CapPerYear = 12;

    public static readonly TimeSpan CapWindow = TimeSpan.FromDays(365);

    public const string ReasonReferrer = "referral";
    public const string ReasonWelcome = "referral_welcome";

    /// <summary>No 0, O, 1, I or L: a code read aloud or typed from a screenshot is not mistaken.</summary>
    private const string Alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

    public const int CodeLength = 8;

    [GeneratedRegex("^[A-Z0-9]{6,12}$", RegexOptions.None, 100)]
    private static partial Regex CodePattern();

    /// <summary>A fresh random code of <see cref="CodeLength"/> characters.</summary>
    public static string NewCode()
    {
        Span<char> chars = stackalloc char[CodeLength];
        for (var i = 0; i < chars.Length; i++)
        {
            chars[i] = Alphabet[RandomNumberGenerator.GetInt32(Alphabet.Length)];
        }

        return new string(chars);
    }

    /// <summary>The code as stored (trimmed, upper case), or null when the text cannot be a code.</summary>
    public static string? Normalize(string? text)
    {
        var code = text?.Trim().ToUpperInvariant();
        return code is not null && CodePattern().IsMatch(code) ? code : null;
    }

    /// <summary>
    /// True when the account that opens the new business already owns the referring business: it cannot refer
    /// itself, and one account's second business is no new customer.
    /// </summary>
    public static bool IsSelfReferral(IEnumerable<Guid> referrerOwnerAccounts, Guid callerAccount) =>
        referrerOwnerAccounts.Contains(callerAccount);

    /// <summary>Whether a referrer with <paramref name="creditsInWindow"/> referral credits in the last year may earn one more.</summary>
    public static bool UnderCap(int creditsInWindow) => creditsInWindow < CapPerYear;
}
