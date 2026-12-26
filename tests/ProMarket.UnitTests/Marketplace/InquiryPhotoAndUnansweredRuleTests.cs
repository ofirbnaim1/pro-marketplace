using FluentAssertions;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.Modules.Marketplace.Domain;
using Xunit;

namespace ProMarket.UnitTests.Marketplace;

/// <summary>
/// Task INQ-2: what one send of the chat may carry (docs/56 section 1.2) and rule R-7's decision (docs/51 section 4,
/// docs/56 section 1.3): three inquiries in a row unanswered for 24 hours pause the business.
/// </summary>
public sealed class InquiryPhotoAndUnansweredRuleTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 25, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public void ASend_IsText_PhotosOrBoth_UpToTheLimit_EachPhotoOnce()
    {
        var a = Guid.CreateVersion7();
        var b = Guid.CreateVersion7();

        InquiryRules.Message("  שלום  ", null, 5).Should().Be(new CleanMessage("שלום", []));
        var photos = InquiryRules.Message(" ", [a, b], 5);
        photos.Body.Should().BeNull("text is optional with photos");
        photos.MediaIds.Should().Equal(a, b);
        InquiryRules.Message("הנה", [a], 5).Body.Should().Be("הנה");

        Code(() => InquiryRules.Message(null, null, 5)).Should().Be("message.body_required");
        Code(() => InquiryRules.Message(null, [.. Enumerable.Range(0, 6).Select(_ => Guid.CreateVersion7())], 5)).Should().Be("message.too_many_photos");
        Code(() => InquiryRules.Message(null, [a, a], 5)).Should().Be("message.photo_invalid");
        Code(() => InquiryRules.Message(null, [Guid.Empty], 5)).Should().Be("message.photo_invalid");
        Code(() => InquiryRules.Message(new string('x', 2001), [a], 5)).Should().Be("message.body_too_long");
    }

    [Theory]
    [InlineData(null, 5)]
    [InlineData("3", 3)]
    [InlineData("10", 10)]
    [InlineData("0", 5)]
    [InlineData("11", 5)]
    [InlineData("many", 5)]
    public void ThePhotosPerMessage_AreConfigurable_From1To10_Default5(string? setting, int expected)
    {
        var limits = InquiryPhotoLimits.From(name => name == "INQUIRY_PHOTOS_PER_MESSAGE" ? setting : null);

        limits.PerMessage.Should().Be(expected);
        limits.PerInquiryPerSide.Should().Be(30);
    }

    [Fact]
    public void ThreeUnansweredInARow_PauseTheBusiness()
    {
        var decision = UnansweredRule.Evaluate([Unanswered(30), Unanswered(40), Unanswered(50)], Now, null);

        decision.Pause.Should().BeTrue();
        decision.Unanswered.Should().HaveCount(3);
    }

    [Fact]
    public void AnAnswerWithin24Hours_AmongTheLastThree_KeepsTheBusinessListed()
    {
        UnansweredRule.Evaluate([Unanswered(30), Answered(40, after: TimeSpan.FromHours(23)), Unanswered(50), Unanswered(60)], Now, null)
            .Pause.Should().BeFalse("the run is broken by the answer");
        UnansweredRule.Evaluate([Unanswered(30), Unanswered(40), Answered(50, after: TimeSpan.FromHours(25))], Now, null)
            .Pause.Should().BeTrue("an answer after 24 hours is late");
        UnansweredRule.Evaluate([Answered(30, after: TimeSpan.FromHours(1)), Unanswered(40), Unanswered(50), Unanswered(60)], Now, null)
            .Pause.Should().BeFalse("only the latest three count, and the latest was answered");
    }

    [Fact]
    public void AnInquiryStillInsideIts24Hours_DoesNotCountYet()
    {
        UnansweredRule.Evaluate([Unanswered(5), Unanswered(30), Unanswered(40)], Now, null).Pause.Should().BeFalse();
        UnansweredRule.Evaluate([Unanswered(5), Unanswered(30), Unanswered(40), Unanswered(50)], Now, null).Pause.Should().BeTrue();
    }

    [Fact]
    public void ErasedInquiries_AndThoseClosedUnansweredWithinTheDay_AreSkipped()
    {
        var withdrawn = Unanswered(35) with { ClosedAt = Now.AddHours(-34) };
        var erased = Unanswered(45) with { Erased = true };
        UnansweredRule.Evaluate([Unanswered(30), withdrawn, erased, Unanswered(50)], Now, null).Pause.Should().BeFalse("two count");
        UnansweredRule.Evaluate([Unanswered(30), withdrawn, erased, Unanswered(50), Unanswered(60)], Now, null).Pause.Should().BeTrue();

        var closedLate = Unanswered(35) with { ClosedAt = Now.AddHours(-1) };
        UnansweredRule.Evaluate([Unanswered(30), closedLate, Unanswered(50)], Now, null).Pause.Should().BeTrue("closed after its 24 hours: it was ignored");
    }

    [Fact]
    public void AfterAResume_OnlyNewerInquiriesCount_AndOldOnesNeverDo()
    {
        UnansweredRule.Evaluate([Unanswered(30), Unanswered(40), Unanswered(50)], Now, Now.AddHours(-45))
            .Pause.Should().BeFalse("two came after the resume");
        UnansweredRule.Evaluate([Unanswered(30 * 24 + 1), Unanswered(30 * 24 + 2), Unanswered(30 * 24 + 3)], Now, null)
            .Pause.Should().BeFalse("older than the 30-day look-back");
    }

    [Fact]
    public void ThePause_IsTheLastReason_OfRuleR1()
    {
        var complete = new ListingFacts("approved", "active", "מיזוג השרון", 1, 1, 1);
        ListingRule.Evaluate(complete with { PausedForUnanswered = true }).Missing.Should().Equal(ListingRule.Paused);
        ListingRule.Evaluate(complete with { Published = false, PausedForUnanswered = true }).Missing
            .Should().Equal(ListingRule.Published, ListingRule.Paused);
    }

    private static UnansweredFacts Unanswered(int hoursAgo) =>
        new(Guid.CreateVersion7(), Now.AddHours(-hoursAgo), null, null, false);

    private static UnansweredFacts Answered(int hoursAgo, TimeSpan after) =>
        new(Guid.CreateVersion7(), Now.AddHours(-hoursAgo), Now.AddHours(-hoursAgo) + after, null, false);

    private static string Code(Func<object> act) =>
        FluentActions.Invoking(act).Should().Throw<DomainRuleViolationException>().Which.Code;
}
