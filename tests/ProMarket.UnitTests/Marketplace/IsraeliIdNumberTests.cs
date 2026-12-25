using FluentAssertions;
using ProMarket.Platform.Modules.Marketplace.Domain;
using Xunit;

namespace ProMarket.UnitTests.Marketplace;

/// <summary>The check digit of an Israeli ת.ז / ע.מ / ח.פ number, and the review-text pre-screen. Fictional numbers only.</summary>
public sealed class IsraeliIdNumberTests
{
    [Theory]
    [InlineData("123456782")]
    [InlineData("512345679")]
    [InlineData("514000124")]
    [InlineData("000000018")]
    [InlineData("00000018")] // eight digits are padded with a leading zero
    public void ValidNumbers_Pass(string number) => IsraeliIdNumber.IsValid(number).Should().BeTrue();

    [Theory]
    [InlineData("123456789")]
    [InlineData("512345678")]
    [InlineData("000000000x")]
    [InlineData("12345678")] // pads to 012345678, which does not add up
    [InlineData("1234567")]
    [InlineData("1234567890")]
    [InlineData("12a456782")]
    [InlineData("")]
    [InlineData(null)]
    public void InvalidNumbers_AreRefused(string? number) => IsraeliIdNumber.IsValid(number).Should().BeFalse();

    [Theory]
    [InlineData(null, null)]
    [InlineData("   ", null)]
    [InlineData("הגיעו בזמן ועבדו נקי", null)]
    [InlineData("שירות מצוין, מחיר הוגן, ממליץ מאוד", null)]
    [InlineData("תתקשרו אלי 050-300-1234", "phone")]
    [InlineData("התקשרו 0503001234 בבקשה", "phone")]
    [InlineData("+972 50 300 1234", "phone")]
    [InlineData("יש לי אתר www.example.co.il", "link")]
    [InlineData("ראו https://example.com/x", "link")]
    [InlineData("שלחו מייל dana@example.com", "email")]
    [InlineData("איש חרא ולא חוזר", "blocklist")]
    [InlineData("What a SHIT job", "blocklist")]
    [InlineData("הוא בן זונה", "blocklist")]
    public void HoldReason_FlagsLinksContactsAndProfanity_AndLeavesCleanTextAlone(string? text, string? expected) =>
        ReviewTextScreen.HoldReason(text).Should().Be(expected);

    [Fact]
    public void HoldReason_DoesNotMistakePricesAndDatesForPhones() =>
        ReviewTextScreen.HoldReason("שילמתי 1500 ש\"ח ב-12.03.2026, העבודה לקחה 3 שעות").Should().BeNull();
}
