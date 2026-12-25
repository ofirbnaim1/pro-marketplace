namespace ProMarket.Platform.Modules.Billing.Domain;

/// <summary>
/// The ProMarket plans seeded by migration 0109 (docs/53 section 2). Migration 0140 retired `team`: there is no seat
/// limit on any plan (decision P-9).
/// </summary>
public static class Plans
{
    public const string Trial = "trial";
    public const string Founders = "founders";
    public const string Pro = "pro";

    public static readonly Guid TrialVersionId = Guid.Parse("00000000-0000-7000-8000-0000000000b4");

    /// <summary>The plans an owner can buy, cheapest first.</summary>
    public static readonly IReadOnlyList<string> Sold = [Founders, Pro];

    /// <summary>At most this many businesses per area on the founders price (docs/53 section 2).</summary>
    public const int FoundersPerArea = 50;

    public static readonly TimeSpan TrialLength = TimeSpan.FromDays(30);
}

/// <summary>The docs/28 subscription states as stored.</summary>
public static class SubscriptionStates
{
    public const string Trialing = "trialing";
    public const string Active = "active";
    public const string PastDue = "past_due";
    public const string Restricted = "restricted";
    public const string Canceled = "canceled";
}

/// <summary>How an owner's plan choice is carried out.</summary>
public enum PlanChangeKind
{
    /// <summary>A payment on the provider's hosted page first: no saved card, or the subscription is not in good standing.</summary>
    Checkout,

    /// <summary>A dearer plan on a paid subscription: now, with the prorated difference charged to the saved card.</summary>
    Upgrade,

    /// <summary>A cheaper plan on a paid subscription: at the end of the paid month.</summary>
    Downgrade,

    /// <summary>The current plan: nothing to do (or a scheduled downgrade is withdrawn).</summary>
    Same
}

/// <summary>
/// The pure rules of the ProMarket subscription (docs/53 section 3, docs/28 section 4), kept apart from the database so
/// they are unit tested with fixed times.
/// </summary>
public static class SubscriptionRules
{
    /// <summary>R-2: a business in `past_due` stays listed for 7 days, then is restricted (and hidden).</summary>
    public static readonly TimeSpan Grace = TimeSpan.FromDays(7);

    /// <summary>B-5: renewal retries while past_due, two days apart, at most three.</summary>
    public static readonly TimeSpan RetryEvery = TimeSpan.FromDays(2);

    public const int MaxRetries = 3;

    /// <summary>docs/28 section 4: a restricted subscription is canceled after 90 days.</summary>
    public static readonly TimeSpan RestrictedUntilCanceled = TimeSpan.FromDays(90);

    public static PlanChangeKind Classify(string state, bool hasPaymentMethod, string currentPlanKey, long currentPrice, string wantedPlanKey, long wantedPrice)
    {
        if (state != SubscriptionStates.Active || !hasPaymentMethod || currentPlanKey == Plans.Trial)
        {
            return PlanChangeKind.Checkout;
        }

        if (currentPlanKey == wantedPlanKey)
        {
            return PlanChangeKind.Same;
        }

        return wantedPrice > currentPrice ? PlanChangeKind.Upgrade : PlanChangeKind.Downgrade;
    }

    /// <summary>
    /// The difference for the rest of the paid period, rounded to whole agorot, never negative. A period with no time
    /// left costs nothing.
    /// </summary>
    public static long Proration(long currentPrice, long wantedPrice, DateTimeOffset periodStart, DateTimeOffset periodEnd, DateTimeOffset now)
    {
        var total = (periodEnd - periodStart).TotalSeconds;
        var left = (periodEnd - now).TotalSeconds;
        if (total <= 0 || left <= 0 || wantedPrice <= currentPrice)
        {
            return 0;
        }

        return (long)Math.Round((wantedPrice - currentPrice) * Math.Min(1, left / total), MidpointRounding.AwayFromZero);
    }

    /// <summary>
    /// The first paid period after a successful checkout. Paying during the trial keeps the trial's free days: the paid
    /// month starts when the trial would have ended.
    /// </summary>
    public static (DateTimeOffset Start, DateTimeOffset End) FirstPaidPeriod(string state, DateTimeOffset? trialEndsAt, DateTimeOffset now)
    {
        var from = state == SubscriptionStates.Trialing && trialEndsAt > now ? trialEndsAt.Value : now;
        return (now, from.AddMonths(1));
    }

    /// <summary>Whether rule R-1 counts this state as a live subscription (R-2 keeps `past_due` listed during its grace).</summary>
    public static bool Listable(string? state) =>
        state is SubscriptionStates.Trialing or SubscriptionStates.Active or SubscriptionStates.PastDue;

    /// <summary>What the daily job does with one subscription at <paramref name="now"/>.</summary>
    public static DueStep Due(DueFacts s, DateTimeOffset now) => s.State switch
    {
        SubscriptionStates.Trialing when s.TrialEndsAt <= now => s.CancelAtPeriodEnd ? DueStep.Cancel : DueStep.Restrict,
        SubscriptionStates.Active when s.CurrentPeriodEnd <= now => s.CancelAtPeriodEnd ? DueStep.Cancel : DueStep.Renew,
        SubscriptionStates.PastDue when s.GraceEndsAt <= now => s.CancelAtPeriodEnd ? DueStep.Cancel : DueStep.Restrict,
        SubscriptionStates.PastDue when s.NextRetryAt <= now && s.RetryCount < MaxRetries => DueStep.Retry,
        SubscriptionStates.Restricted when s.RestrictedAt + RestrictedUntilCanceled <= now => DueStep.Cancel,
        _ => DueStep.None
    };
}

public sealed record DueFacts(
    string State,
    DateTimeOffset? TrialEndsAt,
    DateTimeOffset? CurrentPeriodEnd,
    DateTimeOffset? GraceEndsAt,
    DateTimeOffset? NextRetryAt,
    int RetryCount,
    DateTimeOffset? RestrictedAt,
    bool CancelAtPeriodEnd);

public enum DueStep
{
    None,
    Renew,
    Retry,
    Restrict,
    Cancel
}
