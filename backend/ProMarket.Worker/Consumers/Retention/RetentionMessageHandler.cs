using Amazon.Lambda.Core;
using Amazon.Lambda.SQSEvents;
using Serilog;
using ProMarket.Platform.Modules.Retention.Application;

namespace ProMarket.Worker.Consumers.Retention;

/// <summary>
/// The daily run (night board #136, B4). EventBridge Scheduler puts a `retention.daily` message on the work queue once
/// a day; the work itself is <see cref="DailyRun"/>: retention, the marketplace's privacy retention (PRIV-1), the local
/// picture sweep (development only), review requests after inquiries, rule R-7's pause for unanswered inquiries
/// (INQ-2) and the directory rebuild. Logs counts only.
/// </summary>
public sealed class RetentionMessageHandler(ILogger logger, DailyRun run) : IQueueMessageHandler
{
    public async Task HandleAsync(SQSEvent.SQSMessage record, string correlationId, ILambdaContext context)
    {
        var result = await run.RunAsync(CancellationToken.None);
        logger.Information(
            "Retention job: {Invitations} invitations, {InboxItems} inbox items, {Deliveries} deliveries and {Announcements} announcements deleted. CorrelationId={CorrelationId}",
            result.Invitations,
            result.InboxItems,
            result.Deliveries,
            result.Announcements,
            correlationId);

        if (result.Privacy is { } privacy)
        {
            logger.Information(
                "Privacy retention: {Inquiries} inquiries purged ({Messages} messages), {LinksDeleted} review links deleted, {LinksRedacted} redacted, {Challenges} phone sign-in challenges, {Media} pictures released and {Unsent} unsent photos removed. CorrelationId={CorrelationId}",
                privacy.InquiriesPurged,
                privacy.MessagesDeleted,
                privacy.ReviewLinksDeleted,
                privacy.ReviewLinksRedacted,
                privacy.PhoneChallengesDeleted,
                privacy.MediaReleased,
                privacy.UnsentPhotosReleased,
                correlationId);
        }

        if (result.LocalMediaFiles is { } files)
        {
            logger.Information("Local media sweep: {Files} orphan files deleted. CorrelationId={CorrelationId}", files, correlationId);
        }

        if (result.ReviewRequests is { } asked)
        {
            logger.Information("Review requests after inquiries: {Asked} customers asked. CorrelationId={CorrelationId}", asked, correlationId);
        }

        if (result.PausedForUnanswered is { } paused)
        {
            logger.Information("Rule R-7: {Paused} businesses paused for unanswered inquiries. CorrelationId={CorrelationId}", paused, correlationId);
        }

        if (result.Listed is { } listed)
        {
            logger.Information("Directory rebuilt: {Listed} businesses listed. CorrelationId={CorrelationId}", listed, correlationId);
        }
    }
}
