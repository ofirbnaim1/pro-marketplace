using FluentAssertions;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.Modules.Marketplace.Domain;
using Xunit;

namespace ProMarket.UnitTests.Marketplace;

/// <summary>The business page's limits (docs/52 section 3): each broken one is 400 with a stable code and its field.</summary>
public sealed class BusinessPageRulesTests
{
    [Fact]
    public void About_IsTrimmed_EmptyIsNone_AndUpTo1500Characters()
    {
        BusinessPageRules.About("  מתקינים ומתקנים מזגנים  ").Should().Be("מתקינים ומתקנים מזגנים");
        BusinessPageRules.About("   ").Should().BeNull();
        BusinessPageRules.About(null).Should().BeNull();
        BusinessPageRules.About(new string('א', 1500)).Should().HaveLength(1500);

        Violation(() => BusinessPageRules.About(new string('א', 1501))).Should().Be(("business.about_too_long", "about"));
    }

    [Theory]
    [InlineData(null)]
    [InlineData(0)]
    [InlineData(80)]
    public void YearsInBusiness_IsNoneOr0To80(int? years) =>
        BusinessPageRules.YearsInBusiness(years).Should().Be(years);

    [Theory]
    [InlineData(-1)]
    [InlineData(81)]
    public void YearsInBusiness_OutsideTheRange_Is400(int years) =>
        Violation(() => BusinessPageRules.YearsInBusiness(years)).Should().Be(("business.years_invalid", "yearsInBusiness"));

    [Fact]
    public void PriceLines_AreTrimmed_InOrder_WithOptionalPrices()
    {
        var lines = BusinessPageRules.PriceLines(
        [
            new PriceLineInput(" ביקור טכנאי ", 250, null),
            new PriceLineInput("התקנת מזגן", 900, 1500),
            new PriceLineInput("תיקון נזילה", null, null)
        ]);

        lines.Should().Equal(
            new CleanPriceLine("ביקור טכנאי", 250, null),
            new CleanPriceLine("התקנת מזגן", 900, 1500),
            new CleanPriceLine("תיקון נזילה", null, null));
        BusinessPageRules.PriceLines(null).Should().BeEmpty();
    }

    [Fact]
    public void PriceLines_BreakingALimit_Are400OnTheLineAtFault()
    {
        Violation(() => BusinessPageRules.PriceLines([.. Enumerable.Repeat(new PriceLineInput("שורה", 1, 2), 21)]))
            .Should().Be(("business.too_many_price_lines", "priceLines"));
        Violation(() => BusinessPageRules.PriceLines([new PriceLineInput("שורה", 1, 2), new PriceLineInput("  ", 1, 2)]))
            .Should().Be(("price_line.label_required", "priceLines[1].label"));
        Violation(() => BusinessPageRules.PriceLines([new PriceLineInput(new string('א', 81), null, null)]))
            .Should().Be(("price_line.label_too_long", "priceLines[0].label"));
        Violation(() => BusinessPageRules.PriceLines([new PriceLineInput("שורה", -1, null)]))
            .Should().Be(("price_line.price_invalid", "priceLines[0].priceFromIls"));
        Violation(() => BusinessPageRules.PriceLines([new PriceLineInput("שורה", null, 1_000_001)]))
            .Should().Be(("price_line.price_invalid", "priceLines[0].priceToIls"));
        Violation(() => BusinessPageRules.PriceLines([new PriceLineInput("שורה", 500, 400)]))
            .Should().Be(("price_line.range_invalid", "priceLines[0].priceToIls"));
    }

    [Fact]
    public void Ids_CountOnce_InTheOrderSent_UpToTheLimit()
    {
        var a = Guid.CreateVersion7();
        var b = Guid.CreateVersion7();

        BusinessPageRules.Ids([b, a, b], 2, "business.too_many_trades", "tradeIds").Should().Equal(b, a);
        BusinessPageRules.Ids(null, 2, "business.too_many_trades", "tradeIds").Should().BeEmpty();
        Violation(() => BusinessPageRules.Ids([a, b, Guid.CreateVersion7()], 2, "business.too_many_trades", "tradeIds"))
            .Should().Be(("business.too_many_trades", "tradeIds"));
    }

    [Fact]
    public void Pictures_KeepTheOrder_TrimCaptions_AndEmptyIsNone()
    {
        var a = Guid.CreateVersion7();
        var b = Guid.CreateVersion7();

        BusinessPageRules.Pictures([new PictureInput(b, "  מזגן בסלון "), new PictureInput(a, "  ")])
            .Should().Equal(new CleanPicture(b, "מזגן בסלון"), new CleanPicture(a, null));
        BusinessPageRules.Pictures(null).Should().BeEmpty();
    }

    [Fact]
    public void Pictures_TwiceOrWithoutAnId_TooManyOrALongCaption_Are400()
    {
        var a = Guid.CreateVersion7();

        Violation(() => BusinessPageRules.Pictures([new PictureInput(a, null), new PictureInput(a, null)]))
            .Should().Be(("business.pictures_mismatch", "pictures[1].mediaId"));
        Violation(() => BusinessPageRules.Pictures([new PictureInput(null, null)]))
            .Should().Be(("business.pictures_mismatch", "pictures[0].mediaId"));
        Violation(() => BusinessPageRules.Pictures([.. Enumerable.Range(0, 13).Select(_ => new PictureInput(Guid.CreateVersion7(), null))]))
            .Should().Be(("business.too_many_pictures", "pictures"));
        Violation(() => BusinessPageRules.Pictures([new PictureInput(a, new string('א', 121))]))
            .Should().Be(("picture.caption_too_long", "pictures[0].caption"));
    }

    private static (string Code, string? Field) Violation(Func<object?> act)
    {
        var thrown = act.Should().Throw<DomainRuleViolationException>().Which;
        thrown.Kind.Should().Be(ViolationKind.Validation);
        return (thrown.Code, thrown.Field);
    }
}
