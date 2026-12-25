using FluentAssertions;
using ProMarket.Platform.Modules.Marketplace.Domain;
using Xunit;

namespace ProMarket.UnitTests.Marketplace;

/// <summary>Rule R-1 (docs/51 section 4): approved, a trialing or active subscription, a name, a trade, a city and a picture.</summary>
public sealed class ListingRuleTests
{
    private static readonly ListingFacts Complete = new("approved", "active", "מיזוג השרון", 1, 1, 1);

    [Theory]
    [InlineData("active")]
    [InlineData("trialing")]
    [InlineData("past_due")] // R-2: listed during its 7 days of grace (M-9)
    public void ACompleteApprovedBusiness_WithALiveSubscription_IsListed(string subscription)
    {
        var decision = ListingRule.Evaluate(Complete with { SubscriptionState = subscription });

        decision.Listed.Should().BeTrue();
        decision.Missing.Should().BeEmpty();
    }

    [Theory]
    [InlineData("pending")]
    [InlineData("rejected")]
    [InlineData("suspended")]
    public void ABusinessNotApproved_IsNotListed(string status) =>
        ListingRule.Evaluate(Complete with { VerificationStatus = status }).Missing.Should().Equal(ListingRule.Verification);

    [Theory]
    [InlineData("grace")]
    [InlineData("restricted")]
    [InlineData("canceled")]
    [InlineData(null)]
    public void ASubscriptionThatIsNotTrialingOrActive_IsNotListed(string? subscription) =>
        ListingRule.Evaluate(Complete with { SubscriptionState = subscription }).Missing.Should().Equal(ListingRule.Subscription);

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public void ABusinessWithoutAName_IsNotListed(string? name) =>
        ListingRule.Evaluate(Complete with { DisplayName = name }).Missing.Should().Equal(ListingRule.Name);

    [Fact]
    public void ATradeACityAndAPicture_AreEachNeeded()
    {
        ListingRule.Evaluate(Complete with { TradeCount = 0 }).Missing.Should().Equal(ListingRule.Trade);
        ListingRule.Evaluate(Complete with { CityCount = 0 }).Missing.Should().Equal(ListingRule.City);
        ListingRule.Evaluate(Complete with { PictureCount = 0 }).Missing.Should().Equal(ListingRule.Picture);
    }

    [Fact]
    public void ANewBusiness_MissesEverythingButItsName_InAFixedOrder()
    {
        var decision = ListingRule.Evaluate(new ListingFacts("pending", "trialing", "מיזוג השרון", 0, 0, 0));

        decision.Listed.Should().BeFalse();
        decision.Missing.Should().Equal(ListingRule.Verification, ListingRule.Trade, ListingRule.City, ListingRule.Picture);
    }

    [Fact]
    public void APageItsOwnerTookOffline_IsNotListed_AndThatComesLast()
    {
        ListingRule.Evaluate(Complete with { Published = false }).Missing.Should().Equal(ListingRule.Published);
        ListingRule.Evaluate(Complete with { PictureCount = 0, Published = false }).Missing
            .Should().Equal(ListingRule.Picture, ListingRule.Published);
    }
}
