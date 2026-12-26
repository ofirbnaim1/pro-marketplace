namespace ProMarket.Platform.Modules.Notifications.Domain;

/// <summary>
/// The preference groups of docs/30 section 5. A person chooses channels per group; the inbox is always on.
/// `bookings` is the group of the service notices about a person's own inquiries and reviews (the id is kept for the
/// stored rows and the API; the apps word it "my inquiries").
/// </summary>
public static class NotificationGroups
{
    public const string Bookings = "bookings";
    public const string Studio = "studio";

    public static readonly IReadOnlyList<string> All = [Bookings, Studio];

    /// <summary>The group of a kind. Kinds are code (docs/30 section 5); a kind not listed is a service notice.</summary>
    public static string Of(string kind) => kind == "studio.announcement" ? Studio : Bookings;

    /// <summary>A service notice about the person's own inquiry or review goes out with high urgency.</summary>
    public static bool IsServiceNotice(string kind) => Of(kind) == Bookings;
}

/// <summary>A local window that may cross midnight, 22:00 to 08:00.</summary>
public sealed record QuietWindow(TimeOnly Starts, TimeOnly Ends)
{
    public bool Contains(TimeOnly time) => Starts < Ends
        ? time >= Starts && time < Ends
        : time >= Starts || time < Ends;
}

/// <summary>What the router knows about one request for one person, all times already in the studio's zone.</summary>
public sealed record RouteInput(
    string Kind,
    bool PushEnabled,
    bool HasPushSubscription,
    bool PushAvailable,
    QuietWindow Quiet,
    DateTime LocalNow);

/// <summary>One delivery line: <see cref="NotBeforeLocal"/> is set when a queued delivery waits for quiet hours to end.</summary>
public sealed record RouteDecision(string Channel, string Status, string? SkipReason, DateTime? NotBeforeLocal);

/// <summary>
/// The router of docs/30 sections 7 and 8, as a pure function: the inbox is always delivered (the domain code
/// wrote the item); push is skipped with a reason, or queued, possibly until quiet hours end. Email waits for
/// D-1 and is not routed yet.
/// </summary>
public static class NotificationRouter
{
    public const string Inbox = "inbox";
    public const string Push = "push";

    public static RouteDecision RoutePush(RouteInput input)
    {
        if (!input.PushEnabled)
        {
            return Skipped("preference_off");
        }

        if (!input.HasPushSubscription)
        {
            return Skipped("no_subscription");
        }

        if (!input.PushAvailable)
        {
            return Skipped("channel_unavailable");
        }

        if (!input.Quiet.Contains(TimeOnly.FromDateTime(input.LocalNow)))
        {
            return new RouteDecision(Push, "queued", null, null);
        }

        return new RouteDecision(Push, "queued", null, WindowEnd(input.Quiet, input.LocalNow));
    }

    /// <summary>The local end of the quiet window that contains <paramref name="localNow"/>.</summary>
    public static DateTime WindowEnd(QuietWindow quiet, DateTime localNow)
    {
        var end = localNow.Date + quiet.Ends.ToTimeSpan();
        return end > localNow ? end : end.AddDays(1);
    }

    private static RouteDecision Skipped(string reason) => new(Push, "skipped", reason, null);
}
