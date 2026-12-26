using FluentAssertions;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.Modules.Marketplace.Domain;
using Xunit;

namespace ProMarket.UnitTests.Marketplace;

/// <summary>The business's contact phone and weekly hours (tasks CONTACT-1 and HOURS-1, docs/52 section 6).</summary>
public sealed class ContactAndHoursRulesTests
{
    [Theory]
    [InlineData("050-2345678", "+972502345678")]
    [InlineData("0502345678", "+972502345678")]
    [InlineData("+972 50 234 5678", "+972502345678")]
    [InlineData("972502345678", "+972502345678")]
    [InlineData("03-5551234", "+97235551234")]
    [InlineData("077-1234567", "+972771234567")]
    public void Phone_AnyIsraeliSpelling_BecomesE164(string input, string expected) =>
        BusinessContactRules.Phone(input).Should().Be(expected);

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public void Phone_Blank_MeansNoPhone(string? input) => BusinessContactRules.Phone(input).Should().BeNull();

    [Theory]
    [InlineData("12345")]
    [InlineData("+1 415 555 2671")]
    [InlineData("050-23456")]
    [InlineData("hello")]
    [InlineData("+972 1 800 200 200 200 200 200 200 200 200 200")]
    public void Phone_NotAnIsraeliNumber_IsRejected(string input)
    {
        var act = () => BusinessContactRules.Phone(input);
        act.Should().Throw<DomainRuleViolationException>().Which.Code.Should().Be("contact.phone_invalid");
    }

    [Fact]
    public void ShowingAPhoneNeedsAPhone()
    {
        var act = () => BusinessContactRules.RequirePhoneToShow(null, true);
        act.Should().Throw<DomainRuleViolationException>().Which.Code.Should().Be("contact.phone_required");
        BusinessContactRules.RequirePhoneToShow(null, false);
        BusinessContactRules.RequirePhoneToShow("+972502345678", true);
    }

    [Fact]
    public void ClickKind_IsCallOrWhatsApp()
    {
        BusinessContactRules.ClickKind("call").Should().Be("call");
        BusinessContactRules.ClickKind("whatsapp").Should().Be("whatsapp");
        var act = () => BusinessContactRules.ClickKind("sms");
        act.Should().Throw<DomainRuleViolationException>().Which.Code.Should().Be("contact.kind_invalid");
    }

    [Fact]
    public void Hours_AreSevenDays_SortedWithMissingDaysClosed()
    {
        var days = OpeningHours.Clean(
        [
            new HoursDayInput(2, [new HoursRangeInput("14:00", "18:00"), new HoursRangeInput("08:00", "12:30")]),
            new HoursDayInput(0, [new HoursRangeInput("00:00", "24:00")])
        ]);

        days.Select(d => d.Weekday).Should().Equal(0, 1, 2, 3, 4, 5, 6);
        days[0].Ranges.Should().Equal(new HoursRange(0, 1440));
        days[1].Ranges.Should().BeEmpty();
        days[2].Ranges.Should().Equal(new HoursRange(480, 750), new HoursRange(840, 1080));
        OpeningHours.Format(1440).Should().Be("24:00");
        OpeningHours.Format(495).Should().Be("08:15");
    }

    [Theory]
    [InlineData(7, "hours.weekday_invalid")]
    [InlineData(-1, "hours.weekday_invalid")]
    public void Hours_BadWeekday_IsRejected(int weekday, string code) =>
        Code(() => OpeningHours.Clean([new HoursDayInput(weekday, [])])).Should().Be(code);

    [Fact]
    public void Hours_DuplicateDayOverlapReversedAndTooManyRanges_AreRejected()
    {
        Code(() => OpeningHours.Clean([new HoursDayInput(1, []), new HoursDayInput(1, [])])).Should().Be("hours.weekday_duplicate");
        Code(() => OpeningHours.Clean([new HoursDayInput(1, [new HoursRangeInput("08:00", "12:00"), new HoursRangeInput("11:00", "15:00")])])).Should().Be("hours.ranges_overlap");
        Code(() => OpeningHours.Clean([new HoursDayInput(1, [new HoursRangeInput("12:00", "08:00")])])).Should().Be("hours.range_invalid");
        Code(() => OpeningHours.Clean([new HoursDayInput(1, [new HoursRangeInput("08:00", "08:00")])])).Should().Be("hours.range_invalid");
        Code(() => OpeningHours.Clean([new HoursDayInput(1, [new HoursRangeInput("8:00", "12:00")])])).Should().Be("hours.range_invalid");
        Code(() => OpeningHours.Clean([new HoursDayInput(1, [new HoursRangeInput("08:00", "25:00")])])).Should().Be("hours.range_invalid");
        Code(() => OpeningHours.Clean([new HoursDayInput(1, [new HoursRangeInput("08:00", "12:60")])])).Should().Be("hours.range_invalid");
        Code(() => OpeningHours.Clean([new HoursDayInput(1, [new HoursRangeInput("01:00", "02:00"), new HoursRangeInput("03:00", "04:00"), new HoursRangeInput("05:00", "06:00"), new HoursRangeInput("07:00", "08:00")])]))
            .Should().Be("hours.too_many_ranges");
        Code(() => OpeningHours.Clean([null])).Should().Be("hours.weekday_invalid");
    }

    [Fact]
    public void ARangeTouchingTheNextIsAllowed_ButAnEndingMinuteIsNotOpen()
    {
        var days = OpeningHours.Clean([new HoursDayInput(0, [new HoursRangeInput("08:00", "12:00"), new HoursRangeInput("12:00", "16:00")])]);
        OpeningHours.IsOpen(days, 0, 479).Should().BeFalse();
        OpeningHours.IsOpen(days, 0, 480).Should().BeTrue();
        OpeningHours.IsOpen(days, 0, 720).Should().BeTrue();
        OpeningHours.IsOpen(days, 0, 959).Should().BeTrue();
        OpeningHours.IsOpen(days, 0, 960).Should().BeFalse();
        OpeningHours.IsOpen(days, 1, 600).Should().BeFalse();
    }

    [Fact]
    public void Local_IsJerusalemTime_WithSummerAndWinterOffsets()
    {
        // Thursday 2026-07-02 09:30 UTC is 12:30 in Jerusalem (UTC+3); weekday 4 = Thursday.
        OpeningHours.Local(new DateTimeOffset(2026, 7, 2, 9, 30, 0, TimeSpan.Zero)).Should().Be((4, 750));
        // Thursday 2026-12-24 09:30 UTC is 11:30 (UTC+2).
        OpeningHours.Local(new DateTimeOffset(2026, 12, 24, 9, 30, 0, TimeSpan.Zero)).Should().Be((4, 690));
        // Friday 22:30 UTC in winter is already Saturday 00:30 local: weekday 6.
        OpeningHours.Local(new DateTimeOffset(2026, 12, 25, 22, 30, 0, TimeSpan.Zero)).Should().Be((6, 30));
    }

    private static string Code(Action action)
    {
        var act = () => action();
        return act.Should().Throw<DomainRuleViolationException>().Which.Code;
    }
}
