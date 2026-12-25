using ProMarket.Contracts.Api.Marketplace;

namespace ProMarket.Contracts.Api.Platform;

/// <summary>`VerificationQueueItem`.</summary>
public sealed record VerificationQueueItemResponse(
    Guid OrganizationId,
    string Slug,
    string DisplayName,
    string Status,
    IReadOnlyList<TradeResponse> Trades,
    bool LicenceRequired,
    bool HasLicence,
    DateTimeOffset? SubmittedAt,
    DateTimeOffset? DecidedAt);

/// <summary>`VerificationQueue`.</summary>
public sealed record VerificationQueueResponse(IReadOnlyList<VerificationQueueItemResponse> Items);

/// <summary>`VerificationCase`: the numbers in full; reading it is audited.</summary>
public sealed record VerificationCaseResponse(VerificationQueueItemResponse Business, string? RegistrationNumber, string? LicenceNumber, string? Note);

/// <summary>`VerificationDecisionRequest`: approve, reject or suspend; a reason for the last two.</summary>
public sealed record VerificationDecisionRequest(string? Decision, string? Reason);

/// <summary>`ReviewReport`.</summary>
public sealed record ReviewReportResponse(Guid Id, string Reason, string? Note, string ReportedBy, DateTimeOffset CreatedAt);

/// <summary>`ModerationItem`.</summary>
public sealed record ModerationItemResponse(
    Guid ReviewId,
    Guid OrganizationId,
    string BusinessSlug,
    string BusinessName,
    string? ReviewerName,
    ReviewScoresResponse Scores,
    string? Text,
    string Status,
    DateTimeOffset CreatedAt,
    string? Reply,
    IReadOnlyList<ReviewReportResponse> Reports);

/// <summary>`ModerationQueue`.</summary>
public sealed record ModerationQueueResponse(IReadOnlyList<ModerationItemResponse> Items);

/// <summary>`ModerationDecisionRequest`: publish or hide.</summary>
public sealed record ModerationDecisionRequest(string? Decision);
