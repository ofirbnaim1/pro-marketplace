namespace ProMarket.Platform.Modules.Notifications.Domain;

/// <summary>
/// Wall-clock time in the organization's time zone: a delivery held for quiet hours resumes at a local time, and
/// every instant is stored in UTC.
/// </summary>
public static class LocalTime
{
    /// <summary>
    /// The UTC instant of a local date and time. A time that does not exist (the hour skipped when clocks go
    /// forward) moves forward by the skipped amount; a repeated hour takes its first occurrence.
    /// </summary>
    public static DateTimeOffset ToInstant(DateOnly date, TimeOnly time, TimeZoneInfo zone)
    {
        var local = date.ToDateTime(time, DateTimeKind.Unspecified);
        if (zone.IsInvalidTime(local))
        {
            local = local.AddHours(1);
        }

        var offset = zone.IsAmbiguousTime(local) ? zone.GetAmbiguousTimeOffsets(local).Max() : zone.GetUtcOffset(local);
        return new DateTimeOffset(local, offset).ToUniversalTime();
    }
}
