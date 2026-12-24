using Amazon.Lambda.Core;
using Amazon.Lambda.SQSEvents;
using Serilog;
using ProMarket.Platform.Modules.Billing;

namespace ProMarket.Worker.Consumers.Billing;

/// <summary>
/// The daily billing job (docs/53 sections 3 and 4, task M-9): EventBridge Scheduler puts a `billing.daily` message on
/// the work queue once a day; the work itself is <see cref="BillingDailyJob"/>. Logs counts only.
/// </summary>
public sealed class BillingDailyMessageHandler(ILogger logger, BillingDailyJob job, TimeProvider clock) : IQueueMessageHandler
{
    public async Task HandleAsync(SQSEvent.SQSMessage record, string correlationId, ILambdaContext context)
    {
        var s = await job.RunAsync(clock.GetUtcNow(), null, CancellationToken.None);
        logger.Information(
            "Billing job: {Renewed} renewed, {Credited} credited ({Guarantees} lead guarantees), {Failed} failed, {Restricted} restricted, {Canceled} canceled. CorrelationId={CorrelationId}",
            s.Renewed,
            s.Credited,
            s.GuaranteesGranted,
            s.Failed,
            s.Restricted,
            s.Canceled,
            correlationId);
    }
}
