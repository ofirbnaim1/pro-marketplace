using Amazon.Lambda.Core;
using Amazon.Lambda.SQSEvents;
using Serilog;
using ProMarket.Platform.Modules.Retention.Application;

namespace ProMarket.Worker.Consumers.Retention;

/// <summary>
/// The daily retention job (night board #136, B4). EventBridge Scheduler puts a `retention.daily` message on the
/// work queue once a day; the work itself is <see cref="RetentionJob"/>. The same daily run rebuilds the marketplace
/// directory (docs/54 section 2, M-3), which repairs drift such as a subscription that ended without a page change.
/// Logs counts only.
/// </summary>
public sealed class RetentionMessageHandler(ILogger logger, RetentionJob job, Func<CancellationToken, Task<int>>? rebuildDirectory = null) : IQueueMessageHandler
{
    public async Task HandleAsync(SQSEvent.SQSMessage record, string correlationId, ILambdaContext context)
    {
        var (invitations, inboxItems, deliveries, announcements, healthDeclarations) = await job.RunAsync(CancellationToken.None);
        logger.Information(
            "Retention job: {Invitations} invitations, {InboxItems} inbox items, {Deliveries} deliveries, {Announcements} announcements and {HealthDeclarations} replaced health declarations deleted. CorrelationId={CorrelationId}",
            invitations,
            inboxItems,
            deliveries,
            announcements,
            healthDeclarations,
            correlationId);

        if (rebuildDirectory is not null)
        {
            var listed = await rebuildDirectory(CancellationToken.None);
            logger.Information("Directory rebuilt: {Listed} businesses listed. CorrelationId={CorrelationId}", listed, correlationId);
        }
    }
}
