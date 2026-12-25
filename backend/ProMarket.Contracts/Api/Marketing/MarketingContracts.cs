using System.Text.Json;

namespace ProMarket.Contracts.Api.Marketing;

/// <summary>`PublicPage` (docs/37 section 4.4): the studio's public page settings. Send `Version` back in If-Match.</summary>
public sealed record PublicPageResponse(
    bool Enabled,
    bool OpenJoin,
    Guid? IntroProductId,
    string? SuggestWeeklyAt,
    string Version,
    string? InstagramHandle,
    Guid? ReferralRewardProductId,
    IReadOnlyList<ListedProductBody> ListedProducts);

/// <summary>
/// `PublicPageInput`: `enabled` and `openJoin` are required. Every other field is kept when it is left out and cleared
/// when it is sent as null, so each is a raw element: `Undefined` when absent, `Null` when cleared (#396 review).
/// The elements have no `= default`: the JSON reader passes `Undefined` for a missing member anyway, and the OpenAPI
/// schema exporter cannot write `default(JsonElement)` as a default value (`GET /openapi/v1.json` answered 500,
/// SEC-2 F-6).
/// </summary>
public sealed record UpdatePublicPageRequest(
    bool? Enabled,
    bool? OpenJoin,
    JsonElement IntroProductId,
    JsonElement SuggestWeeklyAt,
    JsonElement InstagramHandle,
    JsonElement ReferralRewardProductId,
    IReadOnlyList<ListedProductBody>? ListedProducts = null);

/// <summary>`ListedProduct` (SL-4, SL-5): the array order is the public order.</summary>
public sealed record ListedProductBody(Guid ProductId, bool NewcomersOnly, DateOnly? PublicUntil, string? Blurb);

/// <summary>`PublicStudio` (docs/37 section 4.2): what anyone sees of a studio whose public page is on.</summary>
public sealed record PublicStudioResponse(
    string Slug,
    string Name,
    string AppName,
    string AccentId,
    Uri? LogoUrl,
    Uri? CoverUrl,
    string TimeZone,
    PublicIntroOfferResponse? IntroOffer,
    bool OpenJoin);

public sealed record PublicIntroOfferResponse(string Name, int? PriceAgorot);

/// <summary>`PublicJoinRequest`: the first-touch source code the members app kept, if any.</summary>
public sealed record PublicJoinRequest(string? Src);

/// <summary>`PublicJoinResponse`: the membership and whether it is new.</summary>
public sealed record PublicJoinResponse(Guid OrganizationId, Guid MembershipId, bool Created);

/// <summary>`MarketingLinkInput`: where the link goes, which template made it, and the class it points at.</summary>
public sealed record CreateMarketingLinkRequest(string? Channel, string? Template, Guid? SessionId, MarketingTargetBody? Target = null);

/// <summary>`MarketingTarget` (SL-1): `session`, `schedule`, `offer` or `prices`, with the session's or product's id.</summary>
public sealed record MarketingTargetBody(string Kind, Guid? Id);

/// <summary>`PublicLinkTarget` (SL-1, SL-8, R-1).</summary>
public sealed record PublicLinkTargetResponse(MarketingTargetBody Target, string? InviterFirstName, PublicLinkRewardResponse? Reward);

/// <summary>`PublicLinkReward` (R-1): the pass the studio gives the member when her friend's first class is attended.</summary>
public sealed record PublicLinkRewardResponse(string ProductName);

/// <summary>`MarketingLink`: `Url` is the members-app address with `?src=`.</summary>
public sealed record MarketingLinkResponse(Guid Id, string Code, string Channel, string? Template, Guid? SessionId, Uri Url, DateTimeOffset CreatedAt, MarketingTargetBody Target, bool? ShowName);

/// <summary>`SourceReport` (docs/37 section 6): per channel and per link, new members, bookings and attended bookings.</summary>
public sealed record SourceReportResponse(int Days, IReadOnlyList<ChannelSourceResponse> ByChannel, IReadOnlyList<LinkSourceResponse> ByLink, IReadOnlyList<TargetSourceResponse> ByTarget);

/// <summary>The report's counts per kind of target (SL-1).</summary>
public sealed record TargetSourceResponse(string Kind, int Members, int Bookings, int Attended);

public sealed record ChannelSourceResponse(string Channel, int Members, int Bookings, int Attended);

public sealed record LinkSourceResponse(Guid LinkId, string Code, string Channel, string? Template, Guid? SessionId, DateTimeOffset CreatedAt, int Members, int Bookings, int Attended, MarketingTargetBody Target);

/// <summary>`MyShareLink` (board #530, K2): the caller's own referral link, null until made, and the studio's reward.</summary>
public sealed record MyShareLinkResponse(MarketingLinkResponse? Link, PublicLinkRewardResponse? Reward);

/// <summary>`ShareLinkInput`: a member's own link for a card or a referral.</summary>
public sealed record ShareLinkRequest(string? Channel, Guid? SessionId, bool? ShowName = null);

/// <summary>`PublicBrand` (docs/35 W-4, W-10): a studio's name, accent and logo for its own app and sign-in.</summary>
public sealed record PublicBrandResponse(string Slug, string AppName, string AccentId, Uri? LogoUrl, string? InstagramHandle);
