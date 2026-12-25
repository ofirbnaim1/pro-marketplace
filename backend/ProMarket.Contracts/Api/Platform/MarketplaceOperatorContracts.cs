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
    DateTimeOffset? DecidedAt,
    int PendingLicences = 0);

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

/// <summary>`LicenceCase`: one licence for the operator, number in full, with the manual-check hint of its trade.</summary>
public sealed record LicenceCaseResponse(
    Guid Id,
    TradeResponse Trade,
    string LicenceType,
    string Number,
    string HolderName,
    DateOnly ExpiresOn,
    string Status,
    Uri? PhotoUrl,
    string? DecisionNote,
    DateTimeOffset SubmittedAt,
    DateTimeOffset? DecidedAt,
    string? CheckUrl,
    string? CheckHint);

/// <summary>`LicenceCaseList`: reading it is audited.</summary>
public sealed record LicenceCaseListResponse(IReadOnlyList<LicenceCaseResponse> Items);

/// <summary>`LicenceDecisionRequest`: approve, or reject with a reason the owner sees.</summary>
public sealed record LicenceDecisionRequest(string? Decision, string? Reason);
