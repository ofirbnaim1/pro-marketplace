using System.Text.Json;

namespace ProMarket.Contracts.Api.Platform;

public sealed record PlatformOwnerResponse(Guid UserAccountId, string Email, string? DisplayName);

public sealed record MemberCountsResponse(int Owner, int Admin, int Staff, int Client);

/// <summary>`PlatformOrganization` in contracts/openapi/promarket-api.v1.yaml.</summary>
public sealed record PlatformOrganizationResponse(
    Guid Id,
    string Slug,
    string DisplayName,
    string Status,
    DateTimeOffset CreatedAt,
    PlatformOwnerResponse Owner,
    MemberCountsResponse MemberCounts);

public sealed record PlatformOrganizationPageResponse(IReadOnlyList<PlatformOrganizationResponse> Items, Guid? NextBefore);

public sealed record ReasonRequest(string? Reason);

public sealed record PlatformStatsResponse(int ActiveOrganizations, int SuspendedOrganizations, int Accounts, int ActiveMemberships, int HourlyBackupThreshold);

/// <summary>`AuditEvent`: a studio's audit log entry. `Data` holds the changed fields.</summary>
public sealed record AuditEventResponse(
    Guid Id,
    DateTimeOffset OccurredAt,
    string ActorType,
    string? ActorDisplayName,
    string Action,
    string TargetType,
    Guid? TargetId,
    JsonElement Data);

public sealed record AuditEventPageResponse(IReadOnlyList<AuditEventResponse> Items, Guid? NextBefore);

/// <summary>`ForceOwnerTransferRequest`: the admin who becomes owner, a written reason and the support ticket.</summary>
public sealed record ForceOwnerTransferRequest(Guid ToMembershipId, string? Reason, string? Ticket);

/// <summary>`DeleteOrganizationRequest` (docs/32 section 10): the studio's name, typed by the operator.</summary>
public sealed record DeleteOrganizationRequest(string? ConfirmName);

/// <summary>`OperatorQueueEntry`: one kind of work waiting for a human, with the age of the oldest item.</summary>
public sealed record OperatorQueueEntryResponse(string Key, int Count, DateTimeOffset? OldestAt);

/// <summary>`OperatorQueue`: everything waiting on the operator; `total` 0 means all is handled.</summary>
public sealed record OperatorQueueResponse(IReadOnlyList<OperatorQueueEntryResponse> Items, int Total);
