using ProMarket.Platform.BuildingBlocks.Errors;

namespace ProMarket.Platform.Modules.Marketplace.Domain;

/// <summary>
/// What a feature idea may hold (migration 0160): which app it came from, whether it is a new feature or an improvement
/// to an existing one, a title, optional details, and the operator's status and answer. Text is trimmed; empty
/// optional text is none.
/// </summary>
public static class FeatureIdeaRules
{
    public const int MinTitleLength = 3;
    public const int MaxTitleLength = 120;
    public const int MaxDetailsLength = 2000;
    public const int MaxResponseLength = 500;

    public static readonly IReadOnlySet<string> Apps = new HashSet<string>(StringComparer.Ordinal) { "client", "console" };

    public static readonly IReadOnlySet<string> Kinds = new HashSet<string>(StringComparer.Ordinal) { "new", "improvement" };

    public static readonly IReadOnlySet<string> Statuses = new HashSet<string>(StringComparer.Ordinal) { "new", "reviewing", "planned", "done", "declined" };

    public static string App(string? app) =>
        app is not null && Apps.Contains(app)
            ? app
            : throw new DomainRuleViolationException(ViolationKind.Validation, "feature_idea.app_invalid", "Choose client or console.", "app");

    public static string Kind(string? kind) =>
        kind is not null && Kinds.Contains(kind)
            ? kind
            : throw new DomainRuleViolationException(ViolationKind.Validation, "feature_idea.kind_invalid", "Choose new or improvement.", "kind");

    public static string Title(string? title)
    {
        var text = (title ?? string.Empty).Trim();
        return text.Length is >= MinTitleLength and <= MaxTitleLength
            ? text
            : throw new DomainRuleViolationException(
                ViolationKind.Validation, "feature_idea.title_length", $"Write a title of {MinTitleLength} to {MaxTitleLength} characters.", "title");
    }

    public static string? Details(string? details) => Optional(details, MaxDetailsLength, "feature_idea.details_too_long", "details");

    public static string Status(string? status) =>
        status is not null && Statuses.Contains(status)
            ? status
            : throw new DomainRuleViolationException(ViolationKind.Validation, "feature_idea.status_invalid", "Choose new, reviewing, planned, done or declined.", "status");

    /// <summary>A status filter: none for every idea, otherwise one known status.</summary>
    public static string? StatusFilter(string? status) => string.IsNullOrEmpty(status) ? null : Status(status);

    public static string? Response(string? response) => Optional(response, MaxResponseLength, "feature_idea.response_too_long", "response");

    private static string? Optional(string? value, int max, string code, string field)
    {
        var text = value?.Trim();
        if (string.IsNullOrEmpty(text))
        {
            return null;
        }

        return text.Length <= max
            ? text
            : throw new DomainRuleViolationException(ViolationKind.Validation, code, $"Write at most {max} characters.", field);
    }
}
