namespace ProMarket.Contracts.Api.Marketplace;

/// <summary>`FeatureIdeaInput` in contracts/openapi/promarket-api.v1.yaml (migration 0160).</summary>
public sealed record FeatureIdeaRequest(string? App, string? Kind, string? Title, string? Details);

/// <summary>`FeatureIdea`: one idea as its author sees it.</summary>
public sealed record FeatureIdeaResponse(
    Guid Id,
    string App,
    string Kind,
    string Title,
    string? Details,
    string Status,
    string? Response,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

/// <summary>`FeatureIdeaList`: the account's own ideas, newest first.</summary>
public sealed record FeatureIdeaListResponse(IReadOnlyList<FeatureIdeaResponse> Items);

/// <summary>`OperatorFeatureIdea`: an idea with who wrote it.</summary>
public sealed record OperatorFeatureIdeaResponse(FeatureIdeaResponse Idea, string? AuthorName, string? AuthorContact);

/// <summary>`OperatorFeatureIdeaList`: the operator's list and the count per status.</summary>
public sealed record OperatorFeatureIdeaListResponse(IReadOnlyList<OperatorFeatureIdeaResponse> Items, FeatureIdeaCountsResponse Counts);

/// <summary>`FeatureIdeaCounts`: how many ideas each status holds.</summary>
public sealed record FeatureIdeaCountsResponse(int New, int Reviewing, int Planned, int Done, int Declined);

/// <summary>`FeatureIdeaUpdate`: the operator's status and the answer the author sees.</summary>
public sealed record FeatureIdeaUpdateRequest(string? Status, string? Response);
