namespace ProMarket.Contracts.Api.Privacy;

/// <summary>
/// `TermsStatus`: the current version of the terms of use and privacy policy (`docs/legal/terms-version.json`) and whether
/// the caller's account accepted it. `AcceptedVersion` and `AcceptedAt` are the caller's newest acceptance, which can be of
/// an older version (then `Accepted` is false and the app asks again).
/// </summary>
public sealed record TermsStatusResponse(
    string Version,
    string EffectiveDate,
    string ContentHash,
    bool Accepted,
    string? AcceptedVersion,
    DateTimeOffset? AcceptedAt);

/// <summary>`AcceptTermsRequest`: the version shown (400 `terms.version_required`, 409 `terms.version_outdated`) and the app: `client_web` or `console`.</summary>
public sealed record AcceptTermsRequest(string? Version, string? App);
