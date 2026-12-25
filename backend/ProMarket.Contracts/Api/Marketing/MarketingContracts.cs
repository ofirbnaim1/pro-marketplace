using System.Text.Json;

namespace ProMarket.Contracts.Api.Marketing;

/// <summary>`PublicPage` (docs/37 section 4.4): the business's public page settings. Send `Version` back in If-Match.</summary>
public sealed record PublicPageResponse(bool Enabled, bool OpenJoin, string Version, string? InstagramHandle);

/// <summary>
/// `PublicPageInput`: `enabled` and `openJoin` are required. The Instagram handle is kept when it is left out and
/// cleared when it is sent as null, so it is a raw element: `Undefined` when absent, `Null` when cleared (#396 review).
/// No default value: the OpenAPI schema exporter cannot write `default(JsonElement)`, and the runtime document would
/// fail with a 500.
/// </summary>
public sealed record UpdatePublicPageRequest(bool? Enabled, bool? OpenJoin, JsonElement InstagramHandle);

/// <summary>`PublicStudio` (docs/37 section 4.2): what anyone sees of a business whose public page is on.</summary>
public sealed record PublicStudioResponse(
    string Slug,
    string Name,
    string AppName,
    string AccentId,
    Uri? LogoUrl,
    Uri? CoverUrl,
    string TimeZone,
    bool OpenJoin);

/// <summary>`PublicJoinRequest`: the first-touch source code the members app kept, if any.</summary>
public sealed record PublicJoinRequest(string? Src);

/// <summary>`PublicJoinResponse`: the membership and whether it is new.</summary>
public sealed record PublicJoinResponse(Guid OrganizationId, Guid MembershipId, bool Created);

/// <summary>`MarketingLinkInput`: where the link goes and which template made it.</summary>
public sealed record CreateMarketingLinkRequest(string? Channel, string? Template, MarketingTargetBody? Target = null);

/// <summary>`MarketingTarget` (SL-1): where a link leads; `schedule` is the business's public page.</summary>
public sealed record MarketingTargetBody(string Kind);

/// <summary>`PublicLinkTarget` (SL-1, SL-8).</summary>
public sealed record PublicLinkTargetResponse(MarketingTargetBody Target, string? InviterFirstName);

/// <summary>`MarketingLink`: `Url` is the customer-app address with `?src=`.</summary>
public sealed record MarketingLinkResponse(Guid Id, string Code, string Channel, string? Template, Uri Url, DateTimeOffset CreatedAt, MarketingTargetBody Target, bool? ShowName);

/// <summary>`SourceReport` (docs/37 section 6): per channel and per link, how many new people each brought.</summary>
public sealed record SourceReportResponse(int Days, IReadOnlyList<ChannelSourceResponse> ByChannel, IReadOnlyList<LinkSourceResponse> ByLink, IReadOnlyList<TargetSourceResponse> ByTarget);

/// <summary>The report's count per kind of target (SL-1).</summary>
public sealed record TargetSourceResponse(string Kind, int Members);

public sealed record ChannelSourceResponse(string Channel, int Members);

public sealed record LinkSourceResponse(Guid LinkId, string Code, string Channel, string? Template, DateTimeOffset CreatedAt, int Members, MarketingTargetBody Target);

/// <summary>`MyShareLink` (board #530, K2): the caller's own referral link, null until made.</summary>
public sealed record MyShareLinkResponse(MarketingLinkResponse? Link);

/// <summary>`ShareLinkInput`: a person's own link for a card or a referral.</summary>
public sealed record ShareLinkRequest(string? Channel, bool? ShowName = null);

/// <summary>`PublicBrand` (docs/35 W-4, W-10): a business's name, accent and logo for its own app and sign-in.</summary>
public sealed record PublicBrandResponse(string Slug, string AppName, string AccentId, Uri? LogoUrl, string? InstagramHandle);
