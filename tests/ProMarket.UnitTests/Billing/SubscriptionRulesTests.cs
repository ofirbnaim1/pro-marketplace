using FluentAssertions;
using ProMarket.Platform.Modules.Billing.Domain;
using Xunit;

namespace ProMarket.UnitTests.Billing;

/// <summary>The pure subscription rules of docs/53 section 3 and docs/28 section 4 (task M-9), at fixed times.</summary>
public sealed class SubscriptionRulesTests
{
    private static readonly DateTimeOffset Now = new(2027, 3, 10, 9, 0, 0, TimeSpan.Zero);

    [Theory]
    [InlineData("trialing", false, "trial", 0, "pro", 6900, PlanChangeKind.Checkout)]
    [InlineData("active", false, "pro", 6900, "team", 12900, PlanChangeKind.Checkout)]
    [InlineData("past_due", true, "pro", 6900, "pro", 6900, PlanChangeKind.Checkout)]
    [InlineData("restricted", true, "pro", 6900, "founders", 4900, PlanChangeKind.Checkout)]
    [InlineData("active", true, "pro", 6900, "pro", 6900, PlanChangeKind.Same)]
    [InlineData("active", true, "pro", 6900, "team", 12900, PlanChangeKind.Upgrade)]
    [InlineData("active", true, "founders", 4900, "pro", 6900, PlanChangeKind.Upgrade)]
    [InlineData("active", true, "team", 12900, "pro", 6900, PlanChangeKind.Downgrade)]
    public void Classify_DecidesHowAPlanChoiceIsCarriedOut(string state, bool card, string current, long currentPrice, string wanted, long wantedPrice, PlanChangeKind expected) =>
        SubscriptionRules.Classify(state, card, current, currentPrice, wanted, wantedPrice).Should().Be(expected);

    [Fact]
    public void Proration_ChargesTheDifferenceForTheRestOfThePeriod()
    {
        var start = new DateTimeOffset(2027, 3, 1, 0, 0, 0, TimeSpan.Zero);
        var end = start.AddDays(30);

        SubscriptionRules.Proration(6900, 12900, start, end, start.AddDays(15)).Should().Be(3000);
        SubscriptionRules.Proration(6900, 12900, start, end, start).Should().Be(6000);
        SubscriptionRules.Proration(6900, 12900, start, end, end.AddDays(1)).Should().Be(0, "no time left");
        SubscriptionRules.Proration(12900, 6900, start, end, start.AddDays(1)).Should().Be(0, "a downgrade is never charged");
    }

    [Fact]
    public void PayingDuringTheTrial_KeepsTheTrialDays()
    {
        var trialEnds = Now.AddDays(10);

        SubscriptionRules.FirstPaidPeriod("trialing", trialEnds, Now).End.Should().Be(trialEnds.AddMonths(1));
        SubscriptionRules.FirstPaidPeriod("restricted", Now.AddDays(-5), Now).End.Should().Be(Now.AddMonths(1));
        SubscriptionRules.FirstPaidPeriod("canceled", null, Now).Should().Be((Now, Now.AddMonths(1)));
    }

    [Theory]
    [InlineData("trialing", true)]
    [InlineData("active", true)]
    [InlineData("past_due", true)]
    [InlineData("restricted", false)]
    [InlineData("canceled", false)]
    [InlineData(null, false)]
    public void Listable_FollowsR1AndR2(string? state, bool expected) => SubscriptionRules.Listable(state).Should().Be(expected);

    [Fact]
    public void Due_NamesTheDailyJobsStep()
    {
        var past = Now.AddMinutes(-1);
        var later = Now.AddDays(3);
        static DueFacts Facts(string state, DateTimeOffset? trial = null, DateTimeOffset? period = null, DateTimeOffset? grace = null, DateTimeOffset? retry = null, int retries = 0, DateTimeOffset? restricted = null, bool cancel = false) =>
            new(state, trial, period, grace, retry, retries, restricted, cancel);

        SubscriptionRules.Due(Facts("trialing", trial: later), Now).Should().Be(DueStep.None);
        SubscriptionRules.Due(Facts("trialing", trial: past), Now).Should().Be(DueStep.Restrict, "an unpaid trial restricts (docs/28 section 4)");
        SubscriptionRules.Due(Facts("trialing", trial: past, cancel: true), Now).Should().Be(DueStep.Cancel);
        SubscriptionRules.Due(Facts("active", period: past), Now).Should().Be(DueStep.Renew);
        SubscriptionRules.Due(Facts("active", period: past, cancel: true), Now).Should().Be(DueStep.Cancel);
        SubscriptionRules.Due(Facts("active", period: later), Now).Should().Be(DueStep.None);
        SubscriptionRules.Due(Facts("past_due", period: past, grace: later, retry: past, retries: 1), Now).Should().Be(DueStep.Retry);
        SubscriptionRules.Due(Facts("past_due", period: past, grace: later, retry: past, retries: 3), Now).Should().Be(DueStep.None, "three retries at most");
        SubscriptionRules.Due(Facts("past_due", period: past, grace: past, retry: past), Now).Should().Be(DueStep.Restrict, "R-2: hidden after the 7 days");
        SubscriptionRules.Due(Facts("restricted", restricted: Now.AddDays(-91)), Now).Should().Be(DueStep.Cancel);
        SubscriptionRules.Due(Facts("restricted", restricted: Now.AddDays(-10)), Now).Should().Be(DueStep.None);
    }
}
