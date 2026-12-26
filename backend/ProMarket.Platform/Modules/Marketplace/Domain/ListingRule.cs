namespace ProMarket.Platform.Modules.Marketplace.Domain;

/// <summary>What rule R-1 looks at for one business.</summary>
public sealed record ListingFacts(
    string VerificationStatus,
    string? SubscriptionState,
    string? DisplayName,
    int TradeCount,
    int CityCount,
    int PictureCount,
    bool Published = true,
    bool PausedForUnanswered = false,
    bool LicenceMissing = false);

/// <summary>Whether the business is listed and, when it is not, which conditions are missing, in a fixed order.</summary>
public sealed record ListingDecision(bool Listed, IReadOnlyList<string> Missing);

/// <summary>
/// Rule R-1 (docs/51 section 4): a business appears in the directory only when it is approved, its subscription is
/// `trialing` or `active` (or `past_due` during rule R-2's grace), and its page has a name, a trade, a city and at least one picture. The service stores the
/// result in `marketplace.businesses.listed` after every change of the page; the client never sets it. The owner may
/// also take a complete page out of the directory (task M-2 console, `published` false); that is listed next to last, and
/// rule R-7's pause for unanswered inquiries (`paused`, task INQ-2) last.
/// </summary>
public static class ListingRule
{
    public const string Verification = "verification";

    /// <summary>Task TRUST-1: a licensed trade without an approved licence in force (`LICENCE_REQUIRED_FOR_LISTING`).</summary>
    public const string Licence = "licence";
    public const string Subscription = "subscription";
    public const string Name = "name";
    public const string Trade = "trade";
    public const string City = "city";
    public const string Picture = "picture";
    public const string Published = "published";

    /// <summary>Rule R-7: paused by the daily run after three inquiries in a row went unanswered for 24 hours.</summary>
    public const string Paused = "paused";

    public static ListingDecision Evaluate(ListingFacts facts)
    {
        var missing = new List<string>();
        if (facts.VerificationStatus != "approved")
        {
            missing.Add(Verification);
        }

        if (facts.LicenceMissing)
        {
            missing.Add(Licence);
        }

        // R-2: `past_due` stays listed during its 7 days of grace; the daily billing job then restricts it.
        if (facts.SubscriptionState is not ("trialing" or "active" or "past_due"))
        {
            missing.Add(Subscription);
        }

        if (string.IsNullOrWhiteSpace(facts.DisplayName))
        {
            missing.Add(Name);
        }

        if (facts.TradeCount < 1)
        {
            missing.Add(Trade);
        }

        if (facts.CityCount < 1)
        {
            missing.Add(City);
        }

        if (facts.PictureCount < 1)
        {
            missing.Add(Picture);
        }

        if (!facts.Published)
        {
            missing.Add(Published);
        }

        if (facts.PausedForUnanswered)
        {
            missing.Add(Paused);
        }

        return new ListingDecision(missing.Count == 0, missing);
    }
}
