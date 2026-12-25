using ProMarket.Platform.Modules.Marketplace.Domain;

namespace ProMarket.Platform.Modules.Billing.Domain;

/// <summary>The lifecycle nudges the daily run sends to a business's owners (GROW-2).</summary>
public static class NudgeKinds
{
    public const string TrialWeek = "nudge.trial_week";
    public const string TrialSoon = "nudge.trial_soon";
    public const string PageIncomplete = "nudge.page_incomplete";
    public const string InquiryWaiting = "nudge.inquiry_waiting";
    public const string PaymentFailed = "nudge.payment_failed";
}

/// <summary>
/// Who gets which nudge, as pure rules with fixed times (unit tested); the job in the same module reads the facts and
/// writes the notices. Each nudge is sent once per period (a row in `notifications.nudge_log`).
/// </summary>
public static class NudgeRules
{
    /// <summary>The first trial reminder goes out when this much of the trial is left, the second when <see cref="TrialSoon"/> is.</summary>
    public static readonly TimeSpan TrialWeek = TimeSpan.FromDays(7);

    public static readonly TimeSpan TrialSoon = TimeSpan.FromDays(2);

    /// <summary>A page that is still not listed this long after sign-up gets one reminder.</summary>
    public static readonly TimeSpan PageGrace = TimeSpan.FromDays(3);

    /// <summary>A business is not reminded about a page forever: after this long without finishing it, it is left alone.</summary>
    public static readonly TimeSpan PageGiveUp = TimeSpan.FromDays(30);

    /// <summary>An inquiry nobody answered for this long is a reminder.</summary>
    public static readonly TimeSpan InquiryWait = TimeSpan.FromHours(24);

    /// <summary>An inquiry older than this is no longer chased (the customer has moved on).</summary>
    public static readonly TimeSpan InquiryStale = TimeSpan.FromDays(7);

    /// <summary>
    /// The trial reminder due now: `nudge.trial_soon` in the last 2 days, `nudge.trial_week` in the 5 days before that,
    /// nothing otherwise. A business that paid has left the trial (its state is `active`), so it never gets one.
    /// A job that missed a day sends only the closer reminder.
    /// </summary>
    public static string? TrialNudge(string state, DateTimeOffset? trialEndsAt, DateTimeOffset now)
    {
        if (state != SubscriptionStates.Trialing || trialEndsAt is not { } ends)
        {
            return null;
        }

        var left = ends - now;
        if (left <= TimeSpan.Zero)
        {
            return null;
        }

        if (left <= TrialSoon)
        {
            return NudgeKinds.TrialSoon;
        }

        return left <= TrialWeek ? NudgeKinds.TrialWeek : null;
    }

    /// <summary>True when a page that is not listed should be reminded about now: old enough, not abandoned, something the owner can do.</summary>
    public static bool PageNudgeDue(DateTimeOffset createdAt, DateTimeOffset now, IReadOnlyList<string> actionable) =>
        now - createdAt >= PageGrace && now - createdAt <= PageGiveUp && actionable.Count > 0;

    /// <summary>
    /// What the owner can fix on the page: R-1's missing list without the subscription (billing has its own nudges) and
    /// without the verification when its documents are already in the operator's queue.
    /// </summary>
    public static IReadOnlyList<string> Actionable(IReadOnlyList<string> missing, bool verificationInReview) =>
        [.. missing.Where(m => m != ListingRule.Subscription && !(m == ListingRule.Verification && verificationInReview))];

    /// <summary>True for an inquiry still `new` with no reply, 24 hours old and not yet stale.</summary>
    public static bool InquiryNudgeDue(string status, DateTimeOffset? firstReplyAt, DateTimeOffset createdAt, DateTimeOffset now) =>
        status == "new" && firstReplyAt is null && now - createdAt >= InquiryWait && now - createdAt <= InquiryStale;

    /// <summary>The Hebrew name of a missing listing condition, as the console's editor words it.</summary>
    public static string MissingLabel(string missing) => missing switch
    {
        ListingRule.Name => "שם העסק",
        ListingRule.Trade => "תחום עיסוק",
        ListingRule.City => "עיר שירות",
        ListingRule.Picture => "תמונה אחת לפחות",
        ListingRule.Verification => "אימות זהות",
        ListingRule.Published => "הפעלת הדף בחיפוש",
        _ => missing
    };
}
