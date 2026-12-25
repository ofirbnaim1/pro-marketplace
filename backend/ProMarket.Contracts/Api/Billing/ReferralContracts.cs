namespace ProMarket.Contracts.Api.Billing;

/// <summary>`ReferralInvite` in contracts/openapi/promarket-api.v1.yaml: an invited business's name and status only.</summary>
public sealed record ReferralInviteResponse(string BusinessName, string Status, DateTimeOffset JoinedAt);

/// <summary>`ReferralOverview`: the business's code, who it invited, and the referral months earned in the last year.</summary>
public sealed record ReferralOverviewResponse(string Code, IReadOnlyList<ReferralInviteResponse> Invited, int CreditsThisYear, int CapPerYear);
