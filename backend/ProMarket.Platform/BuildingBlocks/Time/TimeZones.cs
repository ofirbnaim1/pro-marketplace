using System.Diagnostics.CodeAnalysis;
using TimeZoneConverter;

namespace ProMarket.Platform.BuildingBlocks.Time;

/// <summary>
/// The one place that turns a stored IANA time zone id ("Asia/Jerusalem") into a <see cref="TimeZoneInfo"/>.
/// The stored value always stays IANA. Linux (the Lambda) resolves IANA ids natively; Windows does not when
/// InvariantGlobalization is on (no ICU), so the converter's built-in IANA-to-Windows table fills the gap.
/// </summary>
public static class TimeZones
{
    public static bool TryFind(string? id, [NotNullWhen(true)] out TimeZoneInfo? zone)
    {
        zone = null;
        if (string.IsNullOrWhiteSpace(id))
        {
            return false;
        }

        try
        {
            return TZConvert.TryGetTimeZoneInfo(id, out zone);
        }
        catch (Exception e) when (e is TimeZoneNotFoundException or InvalidTimeZoneException)
        {
            zone = null;
            return false;
        }
    }

    public static TimeZoneInfo Find(string id) =>
        TryFind(id, out var zone) ? zone : throw new TimeZoneNotFoundException($"Unknown time zone '{id}'.");
}
