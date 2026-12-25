using System.Globalization;
using ProMarket.Platform.BuildingBlocks.Errors;

namespace ProMarket.Platform.Modules.Marketplace.Domain;

/// <summary>A calendar month of the report: its first day and the first day of the next one (Israel calendar days).</summary>
public readonly record struct ReportMonth(DateOnly Start, DateOnly Next)
{
    public ReportMonth Previous => new(Start.AddMonths(-1), Start);

    /// <summary>"2026-12".</summary>
    public string Key => Start.ToString("yyyy-MM", CultureInfo.InvariantCulture);
}

/// <summary>
/// The monthly report's rules (GROW-1): which months may be asked for and the median of the minutes to the first reply.
/// Comparing a month with the one before it is the caller's two reads of the same query, so no rule hides here.
/// </summary>
public static class BusinessReportRules
{
    /// <summary>How far back a report may go: the counters are small, but nothing older than three years is useful.</summary>
    public const int MaxMonthsBack = 36;

    /// <summary>The month of <paramref name="today"/> (Israel's date).</summary>
    public static ReportMonth Current(DateOnly today) => Of(new DateOnly(today.Year, today.Month, 1));

    /// <summary>The month before the one of <paramref name="today"/>: what the notice on the 1st reports.</summary>
    public static ReportMonth Last(DateOnly today) => Current(today).Previous;

    /// <summary>Parses `YYYY-MM`; null or empty means the current month. 400 `report.month_invalid` for anything else, a future month or one over 36 months back.</summary>
    public static ReportMonth Parse(string? text, DateOnly today)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return Current(today);
        }

        var trimmed = text.Trim();
        if (trimmed.Length != 7
            || !DateOnly.TryParseExact(trimmed + "-01", "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var start))
        {
            throw Invalid();
        }

        var current = Current(today);
        return start > current.Start || start < current.Start.AddMonths(-MaxMonthsBack) ? throw Invalid() : Of(start);
    }

    /// <summary>
    /// The median of the minutes to the first reply, rounded to a whole minute (halves up); null when no inquiry was
    /// answered. The same measure as the directory's `response_minutes_p50`, so the report and the page agree.
    /// </summary>
    public static int? MedianMinutes(IReadOnlyList<int> minutes)
    {
        if (minutes.Count == 0)
        {
            return null;
        }

        var sorted = minutes.Order().ToArray();
        var middle = sorted.Length / 2;
        return sorted.Length % 2 == 1 ? sorted[middle] : (int)Math.Round((sorted[middle - 1] + sorted[middle]) / 2.0, MidpointRounding.AwayFromZero);
    }

    private static ReportMonth Of(DateOnly start) => new(start, start.AddMonths(1));

    private static DomainRuleViolationException Invalid() =>
        new(ViolationKind.Validation, "report.month_invalid", $"Use a month as YYYY-MM, no later than this month and up to {MaxMonthsBack} months back.", "month");
}

/// <summary>The calendar day in Israel, where the businesses are: the stats day and the report's month follow it.</summary>
public static class IsraelCalendar
{
    /// <summary>The zone the SQL statements use too (`AT TIME ZONE`).</summary>
    public const string ZoneId = "Asia/Jerusalem";

    private static readonly TimeZoneInfo Zone = Find();

    public static DateOnly Today(DateTimeOffset now) => DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(now, Zone).DateTime);

    private static TimeZoneInfo Find()
    {
        try
        {
            return TimeZoneInfo.FindSystemTimeZoneById(ZoneId);
        }
        catch (TimeZoneNotFoundException)
        {
            return TimeZoneInfo.FindSystemTimeZoneById("Israel Standard Time");
        }
    }
}
