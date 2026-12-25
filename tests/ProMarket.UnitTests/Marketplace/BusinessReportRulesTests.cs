using FluentAssertions;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.Modules.Marketplace.Domain;
using Xunit;

namespace ProMarket.UnitTests.Marketplace;

/// <summary>The monthly report's math (GROW-1): the month asked for, the previous month, and the median reply time.</summary>
public sealed class BusinessReportRulesTests
{
    private static readonly DateOnly Today = new(2026, 12, 25);

    [Fact]
    public void NoMonth_MeansTheCurrentOne_WithItsPreviousAcrossTheYearEnd()
    {
        var month = BusinessReportRules.Parse(null, new DateOnly(2027, 1, 9));

        month.Start.Should().Be(new DateOnly(2027, 1, 1));
        month.Next.Should().Be(new DateOnly(2027, 2, 1));
        month.Key.Should().Be("2027-01");
        month.Previous.Start.Should().Be(new DateOnly(2026, 12, 1));
        month.Previous.Next.Should().Be(new DateOnly(2027, 1, 1));
        month.Previous.Key.Should().Be("2026-12");
    }

    [Fact]
    public void AMonth_IsParsed_AndTheLastMonthIsWhatTheNoticeOnThe1stReports()
    {
        BusinessReportRules.Parse(" 2026-02 ", Today).Next.Should().Be(new DateOnly(2026, 3, 1));
        BusinessReportRules.Last(new DateOnly(2027, 1, 1)).Key.Should().Be("2026-12");
        BusinessReportRules.Last(new DateOnly(2026, 3, 31)).Key.Should().Be("2026-02");
    }

    [Theory]
    [InlineData("2027-01")]
    [InlineData("2023-11")]
    [InlineData("2026-13")]
    [InlineData("2026-00")]
    [InlineData("2026-1")]
    [InlineData("26-12")]
    [InlineData("december")]
    [InlineData("2026-12-01")]
    public void AnInvalidMonth_IsRefused_WithItsCode(string text)
    {
        var thrown = FluentActions.Invoking(() => BusinessReportRules.Parse(text, Today)).Should().Throw<DomainRuleViolationException>().Which;

        thrown.Code.Should().Be("report.month_invalid");
        thrown.Kind.Should().Be(ViolationKind.Validation);
    }

    [Fact]
    public void TheOldestMonthAllowed_IsThirtySixMonthsBack() =>
        BusinessReportRules.Parse("2023-12", Today).Key.Should().Be("2023-12");

    [Theory]
    [InlineData(new int[0], null)]
    [InlineData(new[] { 40 }, 40)]
    [InlineData(new[] { 90, 10, 30 }, 30)]
    [InlineData(new[] { 10, 30 }, 20)]
    [InlineData(new[] { 10, 31 }, 21)]
    [InlineData(new[] { 5, 9, 1, 200, 7, 8 }, 8)]
    public void TheMedianMinutes_IsTheMiddleOne_AndHalvesRoundUp(int[] minutes, int? expected) =>
        BusinessReportRules.MedianMinutes(minutes).Should().Be(expected);

    [Fact]
    public void TheMedian_IgnoresOneSlowAnswer_WhereAnAverageWouldNot() =>
        BusinessReportRules.MedianMinutes([5, 6, 7, 10_000]).Should().Be(7, "the median of 6 and 7 rounds up; one very late answer does not move it");

    [Fact]
    public void ADayAtTheEdgeOfTheMonth_FollowsIsraelsClock()
    {
        // 22:30 UTC on Dec 31 is already Jan 1 in Israel (UTC+2 in winter).
        IsraelCalendar.Today(new DateTimeOffset(2026, 12, 31, 22, 30, 0, TimeSpan.Zero)).Should().Be(new DateOnly(2027, 1, 1));
        IsraelCalendar.Today(new DateTimeOffset(2026, 12, 31, 21, 30, 0, TimeSpan.Zero)).Should().Be(new DateOnly(2026, 12, 31));
    }
}
