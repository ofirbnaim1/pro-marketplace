using Amazon.Lambda.Core;
using Amazon.Lambda.SQSEvents;
using Serilog;
using ProMarket.Platform.Modules.Privacy.Application;
using ProMarket.Platform.Modules.Retention.Application;

namespace ProMarket.Worker.Consumers.Retention;

/// <summary>
/// The daily retention job (night board #136, B4). EventBridge Scheduler puts a `retention.daily` message on the
/// work queue once a day; the work itself is <see cref="RetentionJob"/>. The same daily run rebuilds the marketplace
/// directory (docs/54 section 2, M-3), which repairs drift such as a subscription that ended without a page change,
/// after issuing the review requests that came due after inquiries (docs/55 section 3.1). The marketplace's privacy
/// retention (<see cref="PrivacyRetentionJob"/>, task PRIV-1) runs in the same message, and, in local development only,
/// the sweep of picture files nothing points at (<see cref="LocalMediaOrphanSweep"/>). Logs counts only.
/// </summary>
public sealed class RetentionMessageHandler(
    ILogger logger,
    RetentionJob job,
    Func<CancellationToken, Task<int>>? rebuildDirectory = null,
    Func<CancellationToken, Task<int>>? issueReviewRequests = null,
    PrivacyRetentionJob? privacy = null,
    LocalMediaOrphanSweep? localMedia = null,
    Func<CancellationToken, Task<int>>? sendMonthlyReports = null) : IQueueMessageHandler
{
    public async Task HandleAsync(SQSEvent.SQSMessage record, string correlationId, ILambdaContext context)
    {
        var (invitations, inboxItems, deliveries, announcements) = await job.RunAsync(CancellationToken.None);
        logger.Information(
            "Retention job: {Invitations} invitations, {InboxItems} inbox items, {Deliveries} deliveries and {Announcements} announcements deleted. CorrelationId={CorrelationId}",
            invitations,
            inboxItems,
            deliveries,
            announcements,
            correlationId);

        if (privacy is not null)
        {
            var result = await privacy.RunAsync(CancellationToken.None);
            logger.Information(
                "Privacy retention: {Inquiries} inquiries purged ({Messages} messages), {LinksDeleted} review links deleted, {LinksRedacted} redacted, {Challenges} phone sign-in challenges and {Media} pictures released. CorrelationId={CorrelationId}",
                result.InquiriesPurged,
                result.MessagesDeleted,
                result.ReviewLinksDeleted,
                result.ReviewLinksRedacted,
                result.PhoneChallengesDeleted,
                result.MediaReleased,
                correlationId);
        }

        if (localMedia is not null)
        {
            var files = await localMedia.RunAsync(CancellationToken.None);
            logger.Information("Local media sweep: {Files} orphan files deleted. CorrelationId={CorrelationId}", files, correlationId);
        }

        if (issueReviewRequests is not null)
        {
            var asked = await issueReviewRequests(CancellationToken.None);
            logger.Information("Review requests after inquiries: {Asked} customers asked. CorrelationId={CorrelationId}", asked, correlationId);
        }

        if (sendMonthlyReports is not null)
        {
            var told = await sendMonthlyReports(CancellationToken.None);
            logger.Information("Monthly report notices: {Told} owners told. CorrelationId={CorrelationId}", told, correlationId);
        }

        if (rebuildDirectory is not null)
        {
            var listed = await rebuildDirectory(CancellationToken.None);
            logger.Information("Directory rebuilt: {Listed} businesses listed. CorrelationId={CorrelationId}", listed, correlationId);
        }
    }
}
