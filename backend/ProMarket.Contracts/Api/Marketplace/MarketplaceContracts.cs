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
    string Version);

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
