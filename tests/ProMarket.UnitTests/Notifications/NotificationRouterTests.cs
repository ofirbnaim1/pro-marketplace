using FluentAssertions;
using ProMarket.Platform.Modules.Notifications.Domain;
using Xunit;

namespace ProMarket.UnitTests.Notifications;

/// <summary>The push routing rules of docs/30 sections 7 and 8, and D-4 (quiet hours 22:00 to 08:00).</summary>
public sealed class NotificationRouterTests
{
    private static readonly QuietWindow Night = new(new TimeOnly(22, 0), new TimeOnly(8, 0));

    [Theory]
    [InlineData("inquiry.new", NotificationGroups.Bookings)]
    [InlineData("inquiry.reply", NotificationGroups.Bookings)]
    [InlineData("review.request", NotificationGroups.Bookings)]
    [InlineData("studio.announcement", NotificationGroups.Studio)]
    public void EveryKind_HasAGroup(string kind, string group) => NotificationGroups.Of(kind).Should().Be(group);

    [Fact]
    public void OnlyServiceNoticesAreUrgent()
    {
        NotificationGroups.IsServiceNotice("inquiry.reply").Should().BeTrue();
        NotificationGroups.IsServiceNotice("studio.announcement").Should().BeFalse();
    }

    [Fact]
    public void PreferenceOff_ComesFirst()
    {
        var decision = NotificationRouter.RoutePush(Input("inquiry.reply", pushEnabled: false));
        decision.Should().Be(new RouteDecision("push", "skipped", "preference_off", null));
    }

    [Fact]
    public void NoSubscription_IsSkipped()
    {
        NotificationRouter.RoutePush(Input("inquiry.reply", hasSubscription: false)).SkipReason.Should().Be("no_subscription");
    }

    [Fact]
    public void WithoutThePushAdapter_NothingLeavesTheApp()
    {
        NotificationRouter.RoutePush(Input("inquiry.reply", available: false)).SkipReason.Should().Be("channel_unavailable");
    }

    [Fact]
    public void OutsideQuietHours_GoesOutAtOnce()
    {
        NotificationRouter.RoutePush(Input("inquiry.reply", now: At(0, 15, 0))).Should().Be(new RouteDecision("push", "queued", null, null));
    }

    [Fact]
    public void AnythingInsideQuietHours_WaitsForTheMorning()
    {
        NotificationRouter.RoutePush(Input("inquiry.reply", now: At(0, 23, 0))).NotBeforeLocal.Should().Be(At(1, 8, 0));
        NotificationRouter.RoutePush(Input("studio.announcement", now: At(1, 3, 0))).NotBeforeLocal.Should().Be(At(1, 8, 0), "after midnight the window ends the same morning");
    }

    [Fact]
    public void AWindowInsideOneDay_Works()
    {
        var afternoon = new QuietWindow(new TimeOnly(13, 0), new TimeOnly(15, 0));
        afternoon.Contains(new TimeOnly(14, 0)).Should().BeTrue();
        afternoon.Contains(new TimeOnly(15, 0)).Should().BeFalse();
        Night.Contains(new TimeOnly(22, 0)).Should().BeTrue();
        Night.Contains(new TimeOnly(8, 0)).Should().BeFalse();
    }

    private static DateTime At(int day, int hour, int minute) => new DateTime(2026, 10, 20, hour, minute, 0, DateTimeKind.Unspecified).AddDays(day);

    private static RouteInput Input(string kind, bool pushEnabled = true, bool hasSubscription = true, bool available = true, DateTime? now = null) =>
        new(kind, pushEnabled, hasSubscription, available, Night, now ?? At(0, 12, 0));
}
