using System.Globalization;
using ProMarket.Platform.BuildingBlocks.Errors;

namespace ProMarket.Platform.Modules.Marketplace.Domain;

/// <summary>One range of a day as the owner sends it: "HH:mm" to "HH:mm" ("24:00" closes at midnight).</summary>
public sealed record HoursRangeInput(string? Opens, string? Closes);

/// <summary>One day as the owner sends it: weekday 0 = Sunday to 6 = Saturday; no ranges means closed.</summary>
public sealed record HoursDayInput(int? Weekday, IReadOnlyList<HoursRangeInput?>? Ranges);

/// <summary>A range after validation, in minutes from local midnight (0 to 1440).</summary>
public readonly record struct HoursRange(int OpensMinute, int ClosesMinute);

/// <summary>A weekday and its ranges, sorted and not overlapping.</summary>
public sealed record HoursDay(int Weekday, IReadOnlyList<HoursRange> Ranges);

/// <summary>
/// Weekly opening hours (task HOURS-1, docs/52 section 6). The week is Sunday (0) to Saturday (6) as in Israel, the
/// times are local wall-clock time in Asia/Jerusalem, a day without ranges is closed, and a range never crosses
/// midnight (a late night is two ranges: one ending at 24:00 and one starting at 00:00 the next day). "Open now" is
/// strictly the hours: the emergency flag is a separate fact and does not make a business "open".
/// </summary>
public static class OpeningHours
{
    public const int MaxRangesPerDay = 3;
    public const string TimeZoneId = "Asia/Jerusalem";

    private static readonly Lazy<TimeZoneInfo> Zone = new(() =>
        TimeZoneInfo.TryFindSystemTimeZoneById(TimeZoneId, out var zone) ? zone : TimeZoneInfo.Utc);

    /// <summary>The seven days, from the owner's input: every weekday at most once, ranges sorted, valid and apart.</summary>
    public static IReadOnlyList<HoursDay> Clean(IReadOnlyList<HoursDayInput?>? days)
    {
        var byDay = new Dictionary<int, IReadOnlyList<HoursRange>>();
        foreach (var day in days ?? [])
        {
            if (day?.Weekday is not (>= 0 and <= 6))
            {
                throw Invalid("hours.weekday_invalid", "weekday is 0 (Sunday) to 6 (Saturday).", "days");
            }

            var weekday = day.Weekday.Value;
            if (byDay.ContainsKey(weekday))
            {
                throw Invalid("hours.weekday_duplicate", "Each weekday appears once.", "days");
            }

            var ranges = (day.Ranges ?? []).Select(r => Range(r)).OrderBy(r => r.OpensMinute).ToList();
            if (ranges.Count > MaxRangesPerDay)
            {
                throw Invalid("hours.too_many_ranges", $"A day has at most {MaxRangesPerDay} ranges.", "days");
            }

            for (var i = 1; i < ranges.Count; i++)
            {
                if (ranges[i].OpensMinute < ranges[i - 1].ClosesMinute)
                {
                    throw Invalid("hours.ranges_overlap", "The ranges of a day must not overlap.", "days");
                }
            }

            byDay[weekday] = ranges;
        }

        return [.. Enumerable.Range(0, 7).Select(d => new HoursDay(d, byDay.GetValueOrDefault(d) ?? []))];
    }

    private static HoursRange Range(HoursRangeInput? range)
    {
        var opens = Minute(range?.Opens);
        var closes = Minute(range?.Closes);
        return opens is { } o && closes is { } c && o < c
            ? new HoursRange(o, c)
            : throw Invalid("hours.range_invalid", "Each range is HH:mm to a later HH:mm (up to 24:00).", "days");
    }

    /// <summary>"HH:mm" as minutes from midnight; "24:00" is 1440; null for anything else.</summary>
    public static int? Minute(string? time)
    {
        if (time is not { Length: 5 } || time[2] != ':'
            || !int.TryParse(time.AsSpan(0, 2), NumberStyles.None, CultureInfo.InvariantCulture, out var hours)
            || !int.TryParse(time.AsSpan(3, 2), NumberStyles.None, CultureInfo.InvariantCulture, out var minutes)
            || minutes > 59)
        {
            return null;
        }

        var total = (hours * 60) + minutes;
        return total <= 1440 ? total : null;
    }

    /// <summary>1440 as "24:00", 495 as "08:15".</summary>
    public static string Format(int minute) =>
        string.Create(CultureInfo.InvariantCulture, $"{minute / 60:00}:{minute % 60:00}");

    /// <summary>The weekday (0 = Sunday) and the minute of the day in Asia/Jerusalem at <paramref name="now"/>.</summary>
    public static (int Weekday, int Minute) Local(DateTimeOffset now)
    {
        var local = TimeZoneInfo.ConvertTime(now, Zone.Value);
        return ((int)local.DayOfWeek, (local.Hour * 60) + local.Minute);
    }

    /// <summary>True when a range of <paramref name="weekday"/> holds <paramref name="minute"/> (opening included, closing not).</summary>
    public static bool IsOpen(IEnumerable<HoursDay> days, int weekday, int minute) =>
        days.Any(d => d.Weekday == weekday && d.Ranges.Any(r => r.OpensMinute <= minute && minute < r.ClosesMinute));

    private static DomainRuleViolationException Invalid(string code, string message, string field) =>
        new(ViolationKind.Validation, code, message, field);
}
