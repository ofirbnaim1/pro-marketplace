using FluentAssertions;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.Modules.Marketplace.Domain;
using Xunit;

namespace ProMarket.UnitTests.Marketplace;

/// <summary>An inquiry's and a message's limits (docs/56 section 1): each broken one is 400 with a stable code and its field.</summary>
public sealed class InquiryRulesTests
{
    private static readonly Guid Trade = Guid.CreateVersion7();
    private static readonly Guid City = Guid.CreateVersion7();

    [Fact]
    public void AnInquiry_IsTrimmed_AndOptionalTextsBecomeNone()
    {
        var clean = InquiryRules.Inquiry(Trade, City, "  המזגן מטפטף מים  ", "today", "  ", " מרכז העיר ");

        clean.Should().Be(new CleanInquiry(Trade, City, "המזגן מטפטף מים", "today", null, "מרכז העיר"));
    }

    [Theory]
    [InlineData(null, "inquiry.description_too_short")]
    [InlineData("קצר מדי", "inquiry.description_too_short")]
    public void ADescription_HasAtLeast10Characters(string? description, string code) =>
        Violation(() => InquiryRules.Inquiry(Trade, City, description, "today", null, null)).Should().Be((code, "description"));

    [Fact]
    public void EveryFieldHasItsOwnCode()
    {
        Violation(() => InquiryRules.Inquiry(null, City, "המזגן מטפטף מים", "today", null, null)).Should().Be(("inquiry.trade_required", "tradeId"));
        Violation(() => InquiryRules.Inquiry(Trade, null, "המזגן מטפטף מים", "today", null, null)).Should().Be(("inquiry.city_required", "cityId"));
        Violation(() => InquiryRules.Inquiry(Trade, City, new string('א', 1501), "today", null, null)).Should().Be(("inquiry.description_too_long", "description"));
        Violation(() => InquiryRules.Inquiry(Trade, City, "המזגן מטפטף מים", "yesterday", null, null)).Should().Be(("inquiry.urgency_invalid", "urgency"));
        Violation(() => InquiryRules.Inquiry(Trade, City, "המזגן מטפטף מים", "flexible", new string('א', 81), null)).Should().Be(("inquiry.preferred_time_too_long", "preferredTime"));
        Violation(() => InquiryRules.Inquiry(Trade, City, "המזגן מטפטף מים", "flexible", null, new string('א', 81))).Should().Be(("inquiry.neighbourhood_too_long", "neighbourhood"));
    }

    [Fact]
    public void AMessage_IsTrimmed_NotEmpty_AndUpTo2000Characters()
    {
        InquiryRules.Message("  שלום  ").Should().Be("שלום");
        InquiryRules.Message(new string('א', 2000)).Should().HaveLength(2000);
        Violation(() => InquiryRules.Message(" \n ")).Should().Be(("message.body_required", "body"));
        Violation(() => InquiryRules.Message(new string('א', 2001))).Should().Be(("message.body_too_long", "body"));
    }

    [Theory]
    [InlineData("contacted")]
    [InlineData("quoted")]
    [InlineData("won")]
    [InlineData("lost")]
    [InlineData("closed")]
    public void TheBusiness_SetsEveryStatusButNew(string status) => InquiryRules.BusinessStatus(status).Should().Be(status);

    [Theory]
    [InlineData("new")]
    [InlineData("done")]
    [InlineData(null)]
    public void TheBusiness_CannotSetOtherStatuses(string? status) =>
        Violation(() => InquiryRules.BusinessStatus(status)).Should().Be(("inquiry.status_invalid", "status"));

    [Fact]
    public void OnlyAClosedInquiry_RefusesMessages()
    {
        InquiryRules.Statuses.Where(s => !InquiryRules.AcceptsMessages(s)).Should().Equal("closed");
    }

    [Fact]
    public void APreview_IsOneLine_CutAtAWordNear120Characters()
    {
        InquiryRules.Preview("שורה\nשנייה").Should().Be("שורה שנייה");
        var preview = InquiryRules.Preview(string.Join(' ', Enumerable.Repeat("מזגן", 60)));
        preview.Should().EndWith("…");
        preview.Length.Should().BeLessThanOrEqualTo(120);
        preview.TrimEnd('…').Should().EndWith("מזגן");
    }

    private static (string Code, string? Field) Violation(Action act)
    {
        var e = act.Should().Throw<DomainRuleViolationException>().Which;
        e.Kind.Should().Be(ViolationKind.Validation);
        return (e.Code, e.Field);
    }
}
