namespace ProMarket.Platform.Modules.Marketplace.Domain;

/// <summary>One inquiry as rule R-7 reads it: when it came, when the business first answered, when it was closed.</summary>
public sealed record UnansweredFacts(Guid InquiryId, DateTimeOffset CreatedAt, DateTimeOffset? FirstReplyAt, DateTimeOffset? ClosedAt, bool Erased);

/// <summary>What the rule decided for one business, and the inquiries it rests on.</summary>
public sealed record UnansweredDecision(bool Pause, IReadOnlyList<Guid> Unanswered);

/// <summary>
/// Rule R-7 (docs/51 section 4; docs/56 section 1.3): a professional who does not answer three inquiries in a row within
/// 24 hours is paused in the directory until they reopen (answer an inquiry, or resume from the console).
/// <list type="bullet">
/// <item>Only inquiries whose 24 hours are over count, so a new inquiry is never held against the business early.</item>
/// <item>Answered means a first business message within the 24 hours.</item>
/// <item>An inquiry the customer erased, or that was closed within its 24 hours without an answer (the customer
/// withdrew it, or the business closed spam), counts neither way: it is skipped.</item>
/// <item>Only inquiries that came after the last resume count (<c>countedFrom</c>), so the inquiries that caused one
/// pause never cause the next.</item>
/// <item>Only the last <see cref="Lookback"/> (30 days) counts.</item>
/// <item>"In a row": the latest three that count must all be unanswered.</item>
/// </list>
/// </summary>
public static class UnansweredRule
{
    public const int InARow = 3;
    public static readonly TimeSpan Window = TimeSpan.FromHours(24);

    /// <summary>Inquiries older than this never count: a quiet business is not paused for its distant past.</summary>
    public static readonly TimeSpan Lookback = TimeSpan.FromDays(30);

    /// <param name="inquiries">The business's inquiries, any order; the service passes the latest few.</param>
    public static UnansweredDecision Evaluate(IEnumerable<UnansweredFacts> inquiries, DateTimeOffset now, DateTimeOffset? countedFrom)
    {
        var latest = inquiries
            .Where(i => countedFrom is not { } from || i.CreatedAt > from)
            .Where(i => i.CreatedAt + Window <= now && i.CreatedAt > now - Lookback)
            .Where(i => !i.Erased)
            .Where(i => !ClosedUnansweredInTime(i))
            .OrderByDescending(i => i.CreatedAt)
            .ThenByDescending(i => i.InquiryId)
            .Take(InARow)
            .ToList();

        var pause = latest.Count == InARow && latest.All(i => !AnsweredInTime(i));
        return new UnansweredDecision(pause, pause ? [.. latest.Select(i => i.InquiryId)] : []);
    }

    public static bool AnsweredInTime(UnansweredFacts inquiry) =>
        inquiry.FirstReplyAt is { } reply && reply <= inquiry.CreatedAt + Window;

    private static bool ClosedUnansweredInTime(UnansweredFacts inquiry) =>
        inquiry.ClosedAt is { } closed && closed <= inquiry.CreatedAt + Window
        && (inquiry.FirstReplyAt is not { } reply || reply > closed);
}
