using ProMarket.Platform.BuildingBlocks.Time;
using System.Globalization;
using FluentAssertions;
using ProMarket.Platform.Modules.Notifications.Domain;
using Xunit;

namespace ProMarket.UnitTests.Notifications;

/// <summary>A local time keeps its wall-clock value across both DST changes in Israel.</summary>
public sealed class LocalTimeTests
{
    private static readonly TimeZoneInfo Israel = TimeZones.Find("Asia/Jerusalem");
    private static readonly TimeOnly HalfPastFive = new(17, 30);

    [Theory]
    [InlineData("2026-03-26", "2026-03-26T15:30:00Z")]   // Thursday, winter time (+02:00)
    [InlineData("2026-03-27", "2026-03-27T14:30:00Z")]   // Friday, summer time from 02:00 (+03:00)
    [InlineData("2026-10-24", "2026-10-24T14:30:00Z")]   // Saturday, still summer time
    [InlineData("2026-10-25", "2026-10-25T15:30:00Z")]   // Sunday, winter time again
    public void LocalTime_StaysAtHalfPastFive(string date, string utc) =>
        LocalTime.ToInstant(DateOnly.Parse(date, CultureInfo.InvariantCulture), HalfPastFive, Israel).Should().Be(DateTimeOffset.Parse(utc, CultureInfo.InvariantCulture));

    [Fact]
    public void ASkippedHour_MovesForward()
    {
        // 02:30 on 2026-03-27 does not exist in Israel; it becomes 03:30 local, 00:30 UTC.
        LocalTime.ToInstant(new DateOnly(2026, 3, 27), new TimeOnly(2, 30), Israel).Should().Be(DateTimeOffset.Parse("2026-03-27T00:30:00Z", CultureInfo.InvariantCulture));
    }
}
