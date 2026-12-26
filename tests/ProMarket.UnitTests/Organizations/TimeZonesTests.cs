using FluentAssertions;
using ProMarket.Platform.BuildingBlocks.Time;
using Xunit;

namespace ProMarket.UnitTests.Organizations;

public sealed class TimeZonesTests
{
    [Theory]
    [InlineData("Asia/Jerusalem")]
    [InlineData("Europe/London")]
    [InlineData("America/Santiago")]
    [InlineData("UTC")]
    public void IanaIds_ResolveOnEveryOperatingSystem(string id)
    {
        TimeZones.TryFind(id, out var zone).Should().BeTrue();
        zone.Should().NotBeNull();
    }

    [Fact]
    public void Jerusalem_IsTwoHoursAheadOfUtcInWinterAndThreeInSummer()
    {
        var zone = TimeZones.Find("Asia/Jerusalem");

        zone.GetUtcOffset(new DateTimeOffset(2026, 1, 15, 12, 0, 0, TimeSpan.Zero)).Should().Be(TimeSpan.FromHours(2));
        zone.GetUtcOffset(new DateTimeOffset(2026, 7, 15, 12, 0, 0, TimeSpan.Zero)).Should().Be(TimeSpan.FromHours(3));
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("Not/AZone")]
    [InlineData("Mars/Olympus")]
    public void UnknownOrEmptyIds_AreRejected(string id) => TimeZones.TryFind(id, out _).Should().BeFalse();
}
