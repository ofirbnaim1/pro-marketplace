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
    bool Published);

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
    RatingResponse Rating);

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
    IReadOnlyList<CityResponse> Cities);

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
