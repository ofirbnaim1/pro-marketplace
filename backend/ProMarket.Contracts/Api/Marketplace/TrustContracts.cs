namespace ProMarket.Contracts.Api.Marketplace;

// Complaints about a job and licences (task TRUST-1, docs/55 sections 9 and 10, docs/56 section 5).

/// <summary>`CreateComplaintRequest`: what went wrong, in words, and up to five of the customer's photos of this inquiry.</summary>
public sealed record CreateComplaintRequest(string? Category, string? Description, IReadOnlyList<Guid>? MediaIds);

/// <summary>`ComplaintPhoto`: a signed URL (null where storage is off).</summary>
public sealed record ComplaintPhotoResponse(Guid MediaId, Uri? Url, Uri? ThumbnailUrl);

/// <summary>
/// `Complaint`: one report about a job, for the customer who wrote it, the business and the operator. The customer name
/// is for the business only, the counts and the business id for the operator only.
/// </summary>
public sealed record ComplaintResponse(
    Guid Id,
    Guid InquiryId,
    string Category,
    string? Description,
    string Status,
    IReadOnlyList<ComplaintPhotoResponse> Photos,
    string? BusinessAnswer,
    DateTimeOffset? BusinessAnsweredAt,
    DateTimeOffset BusinessDueAt,
    DateTimeOffset DecisionDueAt,
    string? Outcome,
    string? OutcomeNote,
    DateTimeOffset? ClosedAt,
    DateTimeOffset CreatedAt,
    TradeResponse Trade,
    InquiryBusinessResponse? Business,
    string? CustomerName,
    Guid? OrganizationId,
    int? BusinessOpenCount,
    int? BusinessTotalCount);

/// <summary>`ComplaintList`.</summary>
public sealed record ComplaintListResponse(IReadOnlyList<ComplaintResponse> Items, int OpenCount);

/// <summary>`AnswerComplaintRequest`: the business's one answer.</summary>
public sealed record AnswerComplaintRequest(string? Answer);

/// <summary>`DecideComplaintRequest`: resolved, unfounded, referred, warning or suspension, with the note the customer sees.</summary>
public sealed record DecideComplaintRequest(string? Outcome, string? Note);

/// <summary>`LicenceBadge`: a licence in force, on the public page.</summary>
public sealed record LicenceBadgeResponse(string TradeSlug, string LicenceType, string? LicenceLabel, DateOnly ExpiresOn);

/// <summary>`Licence`: as its owner sees it, the number masked.</summary>
public sealed record LicenceResponse(
    Guid Id,
    string LicenceType,
    string NumberMasked,
    string HolderName,
    DateOnly ExpiresOn,
    string Status,
    Uri? PhotoUrl,
    string? DecisionNote,
    DateTimeOffset SubmittedAt,
    DateTimeOffset? DecidedAt);

/// <summary>`LicenceTrade`: one licensed trade of the business and the licence on file for it.</summary>
public sealed record LicenceTradeResponse(TradeResponse Trade, string? LicenceLabel, LicenceResponse? Licence);

/// <summary>`LicenceList`: and whether a licensed trade without a licence in force keeps the business out of the directory.</summary>
public sealed record LicenceListResponse(IReadOnlyList<LicenceTradeResponse> Items, bool RequiredForListing);

/// <summary>`SubmitLicenceRequest`: the number is encrypted before it is stored; the photo is an upload of purpose `licence_photo`.</summary>
public sealed record SubmitLicenceRequest(Guid? TradeId, string? LicenceType, string? Number, string? HolderName, DateOnly? ExpiresOn, Guid? PhotoMediaId);
