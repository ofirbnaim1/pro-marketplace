namespace ProMarket.Contracts.Api.Marketplace;

/// <summary>`Trade` in contracts/openapi/promarket-api.v1.yaml (docs/52 section 2).</summary>
public sealed record TradeResponse(Guid Id, string Slug, string Name, bool Licensed);

/// <summary>`TradeList`.</summary>
public sealed record TradeListResponse(IReadOnlyList<TradeResponse> Items);

/// <summary>`City`.</summary>
public sealed record CityResponse(Guid Id, string Slug, string Name, string Area);

/// <summary>`CityList`.</summary>
public sealed record CityListResponse(IReadOnlyList<CityResponse> Items);

/// <summary>`PriceLine`: whole ILS including VAT; no price means "ask for a quote".</summary>
public sealed record PriceLineResponse(Guid Id, string Label, int? PriceFromIls, int? PriceToIls);

/// <summary>`BusinessListing`: rule R-1 now, and what is missing when the business is not listed.</summary>
public sealed record BusinessListingResponse(bool Listed, IReadOnlyList<string> Missing);

/// <summary>`BusinessPage`: the owner's view of the business page.</summary>
public sealed record BusinessPageResponse(
    string Slug,
    string DisplayName,
    string? About,
    int? YearsInBusiness,
    string VerificationStatus,
    BusinessListingResponse Listing,
    IReadOnlyList<TradeResponse> Trades,
    IReadOnlyList<CityResponse> Cities,
    IReadOnlyList<PriceLineResponse> PriceLines,
    int PictureCount,
    string Version,
    bool Published,
    DateTimeOffset? PausedAt = null);

/// <summary>`SetBusinessPublicationRequest`: put a complete page in the directory, or take it out.</summary>
public sealed record SetBusinessPublicationRequest(bool? Published);

/// <summary>`BusinessPicture`: a picture of work as its owner sees it; the URLs are signed (null where storage is off).</summary>
public sealed record BusinessPictureResponse(Guid MediaId, Uri? Url, Uri? SmallUrl, string? Caption, int? Width, int? Height);

/// <summary>`BusinessPictureList`: the page's pictures in display order and how many a page may have.</summary>
public sealed record BusinessPictureListResponse(IReadOnlyList<BusinessPictureResponse> Items, int MaxPictures);

/// <summary>`BusinessPictureInput`.</summary>
public sealed record BusinessPictureInput(Guid? MediaId, string? Caption);

/// <summary>`ArrangeBusinessPicturesRequest`: every picture of the page once, in display order, with its caption.</summary>
public sealed record ArrangeBusinessPicturesRequest(IReadOnlyList<BusinessPictureInput?>? Pictures);

/// <summary>`PriceLineInput`.</summary>
public sealed record PriceLineRequest(string? Label, int? PriceFromIls, int? PriceToIls);

/// <summary>`UpdateBusinessPageRequest`: replaces the about text, the years in business and the price lines.</summary>
public sealed record UpdateBusinessPageRequest(string? About, int? YearsInBusiness, IReadOnlyList<PriceLineRequest>? PriceLines);

/// <summary>`SetBusinessTradesRequest`.</summary>
public sealed record SetBusinessTradesRequest(IReadOnlyList<Guid>? TradeIds);

/// <summary>`SetBusinessCitiesRequest`.</summary>
public sealed record SetBusinessCitiesRequest(IReadOnlyList<Guid>? CityIds);

/// <summary>`PublicBusinessPicture`: a picture of work; the URL is signed and lives an hour.</summary>
public sealed record PublicBusinessPictureResponse(Uri Url, string? Caption);

/// <summary>`PublicBusiness`: a published business page as anyone sees it (docs/52 section 5, task M-2). Public fields only.</summary>
public sealed record PublicBusinessResponse(
    string Slug,
    string DisplayName,
    string? About,
    int? YearsInBusiness,
    bool Verified,
    IReadOnlyList<TradeResponse> Trades,
    IReadOnlyList<CityResponse> Cities,
    IReadOnlyList<PriceLineResponse> PriceLines,
    IReadOnlyList<PublicBusinessPictureResponse> Pictures,
    RatingResponse Rating,
    int? ResponseMinutes,
    string? Phone = null,
    bool Emergency = false,
    IReadOnlyList<HoursDayResponse>? Hours = null,
    IReadOnlyList<LicenceBadgeResponse>? Licences = null);

/// <summary>`DirectoryEntry`: one listed business in the directory (docs/54, task M-3). Public fields only.</summary>
public sealed record DirectoryEntryResponse(
    string Slug,
    string DisplayName,
    string? Summary,
    Uri? CoverUrl,
    decimal? RatingAverage,
    int RatingCount,
    int? YearsInBusiness,
    bool Verified,
    int? PriceFromIls,
    int? ResponseMinutes,
    IReadOnlyList<TradeResponse> Trades,
    IReadOnlyList<CityResponse> Cities,
    bool Emergency = false,
    bool? OpenNow = null,
    string? LicenceLabel = null);

/// <summary>`HoursRange`: "HH:mm" to "HH:mm" local time in Asia/Jerusalem ("24:00" closes at midnight).</summary>
public sealed record HoursRangeResponse(string Opens, string Closes);

/// <summary>`HoursDay`: weekday 0 = Sunday to 6 = Saturday; no ranges means closed.</summary>
public sealed record HoursDayResponse(int Weekday, IReadOnlyList<HoursRangeResponse> Ranges);

/// <summary>`HoursRangeInput`.</summary>
public sealed record HoursRangeRequest(string? Opens, string? Closes);

/// <summary>`HoursDayInput`.</summary>
public sealed record HoursDayRequest(int? Weekday, IReadOnlyList<HoursRangeRequest?>? Ranges);

/// <summary>`BusinessHours`: the owner's weekly hours (always seven days) and the 24/7 emergency flag (task HOURS-1).</summary>
public sealed record BusinessHoursResponse(bool Emergency, IReadOnlyList<HoursDayResponse> Days);

/// <summary>`SetBusinessHoursRequest`: replaces the week and the flag.</summary>
public sealed record SetBusinessHoursRequest(bool? Emergency, IReadOnlyList<HoursDayRequest?>? Days);

/// <summary>`ContactClickCounts`: clicks on the public page's buttons in the last 30 days.</summary>
public sealed record ContactClickCountsResponse(int Calls, int WhatsApp);

/// <summary>`BusinessContact`: the owner's contact phone (E.164), whether the public page shows it, and the click counts (task CONTACT-1).</summary>
public sealed record BusinessContactResponse(string? Phone, bool ShowPhone, ContactClickCountsResponse Last30Days);

/// <summary>`SetBusinessContactRequest`: the phone in any Israeli spelling (blank removes it) and the switch.</summary>
public sealed record SetBusinessContactRequest(string? Phone, bool? ShowPhone);

/// <summary>`ContactEventRequest`: which public button was tapped, `call` or `whatsapp`. No personal data.</summary>
public sealed record ContactEventRequest(string? Kind);

/// <summary>`FavoriteSlugList`: the slugs of the businesses the customer saved, newest first.</summary>
public sealed record FavoriteSlugListResponse(IReadOnlyList<string> Items);

/// <summary>`FavoriteList`: the saved businesses that are still listed, as directory cards, newest saved first.</summary>
public sealed record FavoriteListResponse(IReadOnlyList<DirectoryEntryResponse> Items);

/// <summary>`DirectoryPage`: a page of results, the trade and city searched, and the next page's cursor.</summary>
public sealed record DirectoryPageResponse(
    TradeResponse? Trade,
    CityResponse? City,
    IReadOnlyList<DirectoryEntryResponse> Items,
    string? NextCursor);

/// <summary>`DirectoryCount`: how many businesses serve a trade in a city.</summary>
public sealed record DirectoryCountResponse(string Trade, string City, int Businesses);

/// <summary>`DirectoryCountList`.</summary>
public sealed record DirectoryCountListResponse(IReadOnlyList<DirectoryCountResponse> Items);

/// <summary>`DirectorySlugPage`: listed businesses' slugs in slug order, for the sitemap (PERF-1).</summary>
public sealed record DirectorySlugPageResponse(IReadOnlyList<string> Items, string? NextCursor);

/// <summary>`CreateInquiryRequest`: what a customer sends from `/p/&lt;slug&gt;/contact` (docs/56 section 1, task M-5).</summary>
public sealed record CreateInquiryRequest(
    string? BusinessSlug,
    Guid? TradeId,
    Guid? CityId,
    string? Description,
    string? Urgency,
    string? PreferredTime,
    string? Neighbourhood,
    bool? WhatsAppOptIn = null);

/// <summary>`InquiryMessageRequest`.</summary>
public sealed record InquiryMessageRequest(string? Body, IReadOnlyList<Guid>? MediaIds = null);

/// <summary>`InquiryPhotoUploadRequest`: the photo's declared type and size (task INQ-2).</summary>
public sealed record InquiryPhotoUploadRequest(string? ContentType, int? Bytes);

/// <summary>`InquiryPhoto`: a finished photo, to send by its id; URLs signed and short-lived.</summary>
public sealed record InquiryPhotoResponse(Guid MediaId, Uri? Url, Uri? ThumbnailUrl, int Width, int Height);

/// <summary>`InquiryStatusRequest`: contacted, quoted, won, lost or closed.</summary>
public sealed record InquiryStatusRequest(string? Status);

/// <summary>`InquiryBusiness`: the business's public name and page slug.</summary>
public sealed record InquiryBusinessResponse(string Slug, string DisplayName);

/// <summary>`InquiryCustomer`: who wrote, for the business only (rule R-6).</summary>
public sealed record InquiryCustomerResponse(string DisplayName, string? Email, string? Phone);

/// <summary>`InquiryMessage`.</summary>
public sealed record InquiryMessageResponse(Guid Id, string Author, string? Body, Uri? PhotoUrl, DateTimeOffset CreatedAt, Uri? PhotoThumbnailUrl = null);

/// <summary>`InquirySummary`: one row of "My inquiries" or of the business's inbox.</summary>
public sealed record InquirySummaryResponse(
    Guid Id,
    string Status,
    string Urgency,
    TradeResponse Trade,
    CityResponse City,
    string Preview,
    string LastAuthor,
    DateTimeOffset LastMessageAt,
    DateTimeOffset CreatedAt,
    int Unread,
    InquiryBusinessResponse? Business,
    string? CustomerName);

/// <summary>`InquiryList`: <c>UnreadConversations</c> drives the badges; <c>NewCount</c> is the business's untouched inquiries.</summary>
public sealed record InquiryListResponse(IReadOnlyList<InquirySummaryResponse> Items, int UnreadConversations, int NewCount);

/// <summary>`Inquiry`: a whole conversation; <c>OtherSideReadAt</c> is the read receipt.</summary>
public sealed record InquiryResponse(
    Guid Id,
    string Status,
    string Urgency,
    string? PreferredTime,
    string? Neighbourhood,
    TradeResponse Trade,
    CityResponse City,
    string Description,
    DateTimeOffset CreatedAt,
    DateTimeOffset? FirstReplyAt,
    DateTimeOffset? OtherSideReadAt,
    IReadOnlyList<InquiryMessageResponse> Messages,
    InquiryBusinessResponse? Business,
    InquiryCustomerResponse? Customer,
    bool ReviewAvailable,
    int MaxPhotosPerMessage = 5);

/// <summary>`InquiryReviewLink`: a fresh token for `/r#&lt;token&gt;`, for the inquiry's customer only (docs/55 section 3.1).</summary>
public sealed record InquiryReviewLinkResponse(string Token);
