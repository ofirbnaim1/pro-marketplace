namespace ProMarket.Contracts.Api.Marketplace;

/// <summary>`BusinessMonthStats` in contracts/openapi/promarket-api.v1.yaml: one month's numbers (GROW-1).</summary>
public sealed record BusinessMonthStatsResponse(
    int PageViews,
    int ContactStarts,
    int Inquiries,
    int InquiriesWon,
    int? FirstReplyMinutes,
    int NewReviews,
    decimal? RatingAverage);

/// <summary>`OverallRating`: the published rating over all time.</summary>
public sealed record OverallRatingResponse(decimal? Average, int Count);

/// <summary>`BusinessReport`: a month, the month before it and the numbers of both.</summary>
public sealed record BusinessReportResponse(
    string Month,
    string PreviousMonth,
    BusinessMonthStatsResponse Current,
    BusinessMonthStatsResponse Previous,
    OverallRatingResponse Overall);
