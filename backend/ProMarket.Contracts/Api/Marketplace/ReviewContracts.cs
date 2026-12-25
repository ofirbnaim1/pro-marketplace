namespace ProMarket.Contracts.Api.Marketplace;

/// <summary>`ReviewScores`: each 1 to 5; `overall` is their mean (docs/55 section 4).</summary>
public sealed record ReviewScoresResponse(int Quality, int Price, int Time, int Attitude, decimal Overall);

/// <summary>`Rating`: a business's published reviews; the scores are null while it has none.</summary>
public sealed record RatingResponse(int Count, decimal? Overall, decimal? Quality, decimal? Price, decimal? Time, decimal? Attitude);

/// <summary>`ReviewReply`: the business's one public reply (rule R-5).</summary>
public sealed record ReviewReplyResponse(string Text, DateTimeOffset RepliedAt);

/// <summary>`PublicReview`: the writer as a first name and an initial; null is a former customer.</summary>
public sealed record PublicReviewResponse(
    Guid Id,
    string? ReviewerName,
    bool Invited,
    ReviewScoresResponse Scores,
    string? Text,
    DateTimeOffset CreatedAt,
    ReviewReplyResponse? Reply);

/// <summary>`PublicReviewPage`.</summary>
public sealed record PublicReviewPageResponse(RatingResponse Rating, IReadOnlyList<PublicReviewResponse> Items, Guid? NextBefore);

/// <summary>`ReviewLinkRequest`: the token from the link's fragment.</summary>
public sealed record ReviewLinkRequest(string? Token);

/// <summary>`ReviewLinkPreview`.</summary>
public sealed record ReviewLinkPreviewResponse(string BusinessSlug, string BusinessName, bool NeedsPhone, DateTimeOffset ExpiresAt, bool NeedsVerifiedPhone);

/// <summary>`WriteReviewRequest`.</summary>
public sealed record WriteReviewRequest(string? Token, string? Phone, int? ScoreQuality, int? ScorePrice, int? ScoreTime, int? ScoreAttitude, string? Text);

/// <summary>`WrittenReview`.</summary>
public sealed record WrittenReviewResponse(Guid ReviewId, string BusinessSlug, string BusinessName);

/// <summary>`ReportReviewRequest`: abuse, not_a_customer, personal_data or other.</summary>
public sealed record ReportReviewRequest(string? Reason, string? Note);

/// <summary>`ReplyToReviewRequest`.</summary>
public sealed record ReplyToReviewRequest(string? Text);

/// <summary>`BusinessReview`: a review as its business sees it.</summary>
public sealed record BusinessReviewResponse(
    Guid Id,
    string? ReviewerName,
    string Source,
    ReviewScoresResponse Scores,
    string? Text,
    string Status,
    DateTimeOffset CreatedAt,
    ReviewReplyResponse? Reply,
    int OpenReports,
    bool ReportedByBusiness);

/// <summary>`BusinessReviewPage`.</summary>
public sealed record BusinessReviewPageResponse(RatingResponse Rating, IReadOnlyList<BusinessReviewResponse> Items, Guid? NextBefore);

/// <summary>`ReviewRequest` in the business's list.</summary>
public sealed record ReviewRequestResponse(
    Guid Id,
    string Source,
    string? CustomerName,
    string? PhoneLast4,
    DateTimeOffset SentAt,
    DateTimeOffset ExpiresAt,
    DateTimeOffset? UsedAt);

/// <summary>`ReviewRequestPage`: with how many were sent in the last 30 days and the limit.</summary>
public sealed record ReviewRequestPageResponse(IReadOnlyList<ReviewRequestResponse> Items, Guid? NextBefore, int SentInWindow, int WindowLimit);

/// <summary>`CreateReviewRequestRequest`.</summary>
public sealed record CreateReviewRequestRequest(string? Phone, string? CustomerName);

/// <summary>`CreatedReviewRequest`: the link is shown once; the business shares it by WhatsApp, SMS or copy.</summary>
public sealed record CreatedReviewRequestResponse(ReviewRequestResponse Request, Uri Link);

/// <summary>`BusinessVerification`: the owner's view; numbers on file are a fixed mask.</summary>
public sealed record BusinessVerificationResponse(
    string Status,
    bool LicenceRequired,
    string? RegistrationNumberMasked,
    string? LicenceNumberMasked,
    DateTimeOffset? SubmittedAt,
    DateTimeOffset? DecidedAt,
    string? Note);

/// <summary>`SubmitVerificationRequest`.</summary>
public sealed record SubmitVerificationRequest(string? RegistrationNumber, string? LicenceNumber);
