namespace ProMarket.Platform.Modules.Marketplace.Domain;

/// <summary>What ranking v1 looks at for one listed business (docs/54 section 4).</summary>
public sealed record RankingFacts(
    decimal? RatingAverage,
    int RatingCount,
    int? ResponseMinutesP50,
    bool HasAbout,
    int PriceLineCount,
    int PictureCount,
    int DaysListed);

/// <summary>
/// Ranking v1 (docs/54 section 4), simple and explainable:
/// <c>score = bayesian_rating * 0.6 + response_score * 0.25 + completeness * 0.15 + newcomer * 0.05</c>, every part
/// between 0 and 1. A business with few reviews is pulled toward <see cref="PriorRating"/>; one with no reviews and no
/// reply data yet (until M-8 and M-5) gets the neutral value, so completeness and the newcomer boost order a new area.
/// Verification is not a term: only approved businesses are listed (R-1). Paid placement does not exist (P-1).
/// </summary>
public static class DirectoryRanking
{
    /// <summary>The rating a business is pulled toward while it has few reviews.</summary>
    public const decimal PriorRating = 4.2m;

    /// <summary>How many reviews the prior weighs, as if it were that many reviews.</summary>
    public const int PriorWeight = 5;

    /// <summary>Pictures beyond this count add nothing to completeness.</summary>
    public const int PicturesForFullMarks = 6;

    /// <summary>A business listed for fewer days than this gets the newcomer boost, so new pages are seen.</summary>
    public const int NewcomerDays = 30;

    /// <summary>The response score while there is no reply data: neither rewarded nor punished.</summary>
    public const decimal NeutralResponse = 0.5m;

    public static decimal Score(RankingFacts facts)
    {
        var score = (BayesianRating(facts) * 0.6m) + (ResponseScore(facts.ResponseMinutesP50) * 0.25m) + (Completeness(facts) * 0.15m)
            + (facts.DaysListed < NewcomerDays ? 0.05m : 0m);
        return Math.Round(score, 6, MidpointRounding.AwayFromZero);
    }

    /// <summary>The average pulled toward the prior, on a 0 to 1 scale (5 stars is 1).</summary>
    public static decimal BayesianRating(RankingFacts facts)
    {
        var count = Math.Max(0, facts.RatingCount);
        var average = facts.RatingAverage is { } a && count > 0 ? Math.Clamp(a, 1m, 5m) : PriorRating;
        var pulled = ((PriorRating * PriorWeight) + (average * count)) / (PriorWeight + count);
        return pulled / 5m;
    }

    /// <summary>1 for an answer within minutes, half at an hour, falling after; neutral with no data.</summary>
    public static decimal ResponseScore(int? medianMinutes) =>
        medianMinutes is { } minutes ? 60m / (60m + Math.Max(0, minutes)) : NeutralResponse;

    /// <summary>A third each for an about text, a price list and pictures of work (up to six).</summary>
    public static decimal Completeness(RankingFacts facts) =>
        ((facts.HasAbout ? 1m : 0m) + (facts.PriceLineCount > 0 ? 1m : 0m)
            + (Math.Min(Math.Max(0, facts.PictureCount), PicturesForFullMarks) / (decimal)PicturesForFullMarks)) / 3m;
}
