using FluentAssertions;
using ProMarket.Platform.Modules.Billing.Domain;
using Xunit;

namespace ProMarket.UnitTests.Billing;

/// <summary>The referral program's pure rules (docs/53 section 8, GROW-2): the code, self-referral and the yearly cap.</summary>
public sealed class ReferralRulesTests
{
    [Fact]
    public void NewCode_IsEightCharacters_FromTheUnambiguousAlphabet_AndDiffers()
    {
        var codes = Enumerable.Range(0, 200).Select(_ => ReferralRules.NewCode()).ToList();

        codes.Should().OnlyContain(c => c.Length == ReferralRules.CodeLength && ReferralRules.Normalize(c) == c);
        codes.Should().OnlyContain(c => !c.Any(ch => "0O1IL".Contains(ch)));
        codes.Distinct().Count().Should().BeGreaterThan(195);
    }

    [Theory]
    [InlineData("abcd2345", "ABCD2345")]
    [InlineData("  K7M2XQ4P ", "K7M2XQ4P")]
    [InlineData("ABC12", null)]
    [InlineData("TOOLONGCODE123", null)]
    [InlineData("AB CD234", null)]
    [InlineData("אבגדהוזח", null)]
    [InlineData("", null)]
    [InlineData(null, null)]
    public void Normalize_AcceptsOnlyCodesTheProgramCouldHaveMade(string? text, string? expected) =>
        ReferralRules.Normalize(text).Should().Be(expected);

    [Fact]
    public void ASelfReferral_IsTheCallerOwningTheReferrer()
    {
        var caller = Guid.NewGuid();

        ReferralRules.IsSelfReferral([Guid.NewGuid(), caller], caller).Should().BeTrue();
        ReferralRules.IsSelfReferral([Guid.NewGuid()], caller).Should().BeFalse();
        ReferralRules.IsSelfReferral([], caller).Should().BeFalse();
    }

    [Theory]
    [InlineData(0, true)]
    [InlineData(11, true)]
    [InlineData(12, false)]
    [InlineData(40, false)]
    public void TheCap_IsTwelveReferralMonthsAYear(int earned, bool mayEarnMore) =>
        ReferralRules.UnderCap(earned).Should().Be(mayEarnMore);
}
