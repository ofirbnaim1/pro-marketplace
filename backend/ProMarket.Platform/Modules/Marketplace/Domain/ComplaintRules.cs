using ProMarket.Platform.BuildingBlocks.Errors;

namespace ProMarket.Platform.Modules.Marketplace.Domain;

/// <summary>A complaint's fields after validation.</summary>
public sealed record CleanComplaint(string Category, string Description, IReadOnlyList<Guid> MediaIds);

/// <summary>
/// The rules of a complaint about a job (task TRUST-1, docs/55 section 9): the categories, the outcomes the operator
/// may choose, the limits, and the response times as working days. The times are working values, an owner decision
/// (docs/55 section 9.4): the business answers within <see cref="BusinessAnswerWorkingDays"/> and the platform decides
/// within <see cref="PlatformDecisionWorkingDays"/>, counted in Israeli working days (Sunday to Thursday; holidays are
/// not excluded yet).
/// </summary>
public static class ComplaintRules
{
    public const int DescriptionMin = 10;
    public const int DescriptionMax = 1500;
    public const int AnswerMin = 2;
    public const int AnswerMax = 1500;
    public const int NoteMin = 5;
    public const int NoteMax = 500;
    public const int MaxPhotos = 5;

    public const int BusinessAnswerWorkingDays = 3;
    public const int PlatformDecisionWorkingDays = 7;

    /// <summary>Complaints one customer may open in a day, across businesses; and in total while earlier ones are open.</summary>
    public const int PerCustomerPerDay = 3;
    public const int OpenPerCustomer = 5;

    /// <summary>Tries (including refused ones) one account may make in an hour, counted before the rules.</summary>
    public const int WritesPerUserPerHour = 10;

    public static readonly IReadOnlyList<string> Categories = ["no_show", "price_changed", "work_quality", "behaviour", "other"];

    public static readonly IReadOnlyList<string> Outcomes = ["resolved", "unfounded", "referred", "warning", "suspension"];

    /// <summary>The Israeli work week: Sunday to Thursday.</summary>
    public static bool IsWorkingDay(DayOfWeek day) => day is not (DayOfWeek.Friday or DayOfWeek.Saturday);

    /// <summary>The end of the <paramref name="days"/>th working day after <paramref name="from"/> (Israel time), as a UTC instant.</summary>
    public static DateTimeOffset AddWorkingDays(DateTimeOffset from, int days)
    {
        var zone = IsraelZone();
        var local = TimeZoneInfo.ConvertTime(from, zone);
        var date = DateOnly.FromDateTime(local.DateTime);
        var left = days;
        while (left > 0)
        {
            date = date.AddDays(1);
            if (IsWorkingDay(date.DayOfWeek))
            {
                left--;
            }
        }

        var end = date.ToDateTime(new TimeOnly(23, 59, 59), DateTimeKind.Unspecified);
        return new DateTimeOffset(end, zone.GetUtcOffset(end)).ToUniversalTime();
    }

    public static CleanComplaint Complaint(string? category, string? description, IReadOnlyList<Guid>? mediaIds)
    {
        if (category is null || !Categories.Contains(category))
        {
            throw Invalid("complaint.category_invalid", "Choose what the problem was.", "category");
        }

        var text = (description ?? string.Empty).Trim();
        if (text.Length < DescriptionMin)
        {
            throw Invalid("complaint.description_too_short", "Describe the problem in a few words.", "description");
        }

        if (text.Length > DescriptionMax)
        {
            throw Invalid("complaint.description_too_long", "The description is at most 1500 characters.", "description");
        }

        var photos = (mediaIds ?? []).ToList();
        if (photos.Count > MaxPhotos)
        {
            throw Invalid("complaint.too_many_photos", $"Attach at most {MaxPhotos} photos.", "mediaIds");
        }

        if (photos.Distinct().Count() != photos.Count || photos.Contains(Guid.Empty))
        {
            throw Invalid("complaint.photo_invalid", "Attach each photo once.", "mediaIds");
        }

        return new CleanComplaint(category, text, photos);
    }

    public static string Answer(string? text)
    {
        var answer = (text ?? string.Empty).Trim();
        if (answer.Length < AnswerMin)
        {
            throw Invalid("complaint.answer_required", "Write your answer.", "answer");
        }

        return answer.Length > AnswerMax
            ? throw Invalid("complaint.answer_too_long", "The answer is at most 1500 characters.", "answer")
            : answer;
    }

    public static string Outcome(string? outcome) =>
        outcome is not null && Outcomes.Contains(outcome)
            ? outcome
            : throw Invalid("complaint.outcome_invalid", "Choose an outcome.", "outcome");

    /// <summary>The note the customer sees with the outcome.</summary>
    public static string Note(string? note)
    {
        var text = (note ?? string.Empty).Trim();
        return text.Length is < NoteMin or > NoteMax
            ? throw Invalid("complaint.note_length", "Write a note of 5 to 500 characters.", "note")
            : text;
    }

    private static TimeZoneInfo IsraelZone()
    {
        try
        {
            return TimeZoneInfo.FindSystemTimeZoneById("Asia/Jerusalem");
        }
        catch (TimeZoneNotFoundException)
        {
            return TimeZoneInfo.FindSystemTimeZoneById("Israel Standard Time");
        }
    }

    private static DomainRuleViolationException Invalid(string code, string message, string field) =>
        new(ViolationKind.Validation, code, message, field);
}
