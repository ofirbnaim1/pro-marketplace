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

/// <summary>`OperatorMfaStatus`: whether this operator sign-in has passed the second factor (SEC-3).</summary>
public sealed record OperatorMfaStatusResponse(bool Required, bool Enrolled, bool Verified, bool StepUpActive, int RecoveryCodesLeft);

/// <summary>`OperatorMfaEnrollment`: the secret as text and as an `otpauth://` link; shown once.</summary>
public sealed record OperatorMfaEnrollmentResponse(string Secret, string ProvisioningUri);

/// <summary>`OperatorMfaCodeRequest`: an authenticator code, or a recovery code when verifying.</summary>
public sealed record OperatorMfaCodeRequest(string? Code);

/// <summary>`OperatorRecoveryCodes`: ten single-use codes, shown once.</summary>
public sealed record OperatorRecoveryCodesResponse(IReadOnlyList<string> Codes);

/// <summary>`OperatorAccessLogEntry`: one call to an operator route. Ids and route names only.</summary>
public sealed record OperatorAccessLogEntryResponse(
    Guid Id,
    DateTimeOffset OccurredAt,
    string OperatorEmail,
    string Action,
    string Method,
    string Route,
    string? TargetType,
    Guid? TargetId,
    string Outcome);

public sealed record OperatorAccessLogPageResponse(IReadOnlyList<OperatorAccessLogEntryResponse> Items, Guid? NextBefore);
