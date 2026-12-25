using FluentAssertions;
using ProMarket.Platform.Modules.Billing.Domain;
using Xunit;

namespace ProMarket.UnitTests.Billing;

/// <summary>Who gets which lifecycle nudge (GROW-2), at fixed times.</summary>
public sealed class NudgeRulesTests
{
    private static readonly DateTimeOffset Now = new(2027, 3, 10, 4, 15, 0, TimeSpan.Zero);

    [Theory]
    [InlineData("trialing", 10 * 24, null)]
    [InlineData("trialing", 7 * 24, "nudge.trial_week")]
    [InlineData("trialing", 5 * 24, "nudge.trial_week")]
    [InlineData("trialing", 3 * 24, "nudge.trial_week")]
    [InlineData("trialing", 2 * 24, "nudge.trial_soon")]
    [InlineData("trialing", 12, "nudge.trial_soon")]
    [InlineData("trialing", -1, null)]
    [InlineData("active", 24, null)]
    [InlineData("restricted", 24, null)]
    public void TheTrialReminder_FollowsTheDaysLeft_AndNeverGoesToABusinessThatPaid(string state, int hoursLeft, string? expected) =>
        NudgeRules.TrialNudge(state, Now.AddHours(hoursLeft), Now).Should().Be(expected);

    [Fact]
    public void ATrialWithoutAnEnd_GetsNoReminder() => NudgeRules.TrialNudge("trialing", null, Now).Should().BeNull();

    [Theory]
    [InlineData(2, false)]
    [InlineData(3, true)]
    [InlineData(29, true)]
    [InlineData(31, false)]
    public void APageNudge_WaitsThreeDays_AndGivesUpAfterAMonth(int daysSinceSignUp, bool due) =>
        NudgeRules.PageNudgeDue(Now.AddDays(-daysSinceSignUp), Now, ["picture"]).Should().Be(due);

    [Fact]
    public void APageNudge_NeedsSomethingTheOwnerCanDo() =>
        NudgeRules.PageNudgeDue(Now.AddDays(-5), Now, []).Should().BeFalse();

    [Fact]
    public void WhatTheOwnerCanFix_LeavesOutTheSubscription_AndVerificationAlreadyInReview()
    {
        string[] missing = ["verification", "subscription", "city", "picture"];

        NudgeRules.Actionable(missing, verificationInReview: false).Should().Equal("verification", "city", "picture");
        NudgeRules.Actionable(missing, verificationInReview: true).Should().Equal("city", "picture");
        NudgeRules.Actionable(["subscription"], false).Should().BeEmpty();
    }

    [Theory]
    [InlineData("new", false, 23, false)]
    [InlineData("new", false, 24, true)]
    [InlineData("new", false, 24 * 7, true)]
    [InlineData("new", false, 24 * 8, false)]
    [InlineData("new", true, 30, false)]
    [InlineData("contacted", false, 30, false)]
    [InlineData("closed", false, 30, false)]
    public void AnInquiryNudge_IsForAnUnansweredNewInquiryAfterADay(string status, bool replied, int ageHours, bool due) =>
        NudgeRules.InquiryNudgeDue(status, replied ? Now : null, Now.AddHours(-ageHours), Now).Should().Be(due);

    [Theory]
    [InlineData("city", "עיר שירות")]
    [InlineData("published", "הפעלת הדף בחיפוש")]
    [InlineData("picture", "תמונה אחת לפחות")]
    public void EveryMissingCondition_HasAHebrewName(string missing, string label) =>
        NudgeRules.MissingLabel(missing).Should().Be(label);
}
