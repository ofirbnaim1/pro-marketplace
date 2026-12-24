using Amazon.Lambda.Core;
using Amazon.Lambda.SQSEvents;
using Serilog;
using ProMarket.Platform.Modules.Notifications.Application;

namespace ProMarket.Worker.Consumers.Notifications;

/// <summary>
/// The hourly `notifications.reminders_hourly` tick (docs/30 sections 8 and 11). The studio's class and pass reminders
/// were removed with the scheduling module (docs/57 SR-6), so the tick only delivers what is queued; it stays a tick of
/// its own so the infrastructure schedule keeps working until a marketplace reminder needs it. Logs counts only.
/// </summary>
public sealed class ReminderMessageHandler(ILogger logger, NotificationDeliveryJob delivery) : IQueueMessageHandler
{
    public async Task HandleAsync(SQSEvent.SQSMessage record, string correlationId, ILambdaContext context)
    {
        var run = await delivery.RunAsync(CancellationToken.None);
        logger.Information(
            "Notification delivery: {Routed} requests routed, {Skipped} push lines skipped, {Accepted} accepted, {Retried} to retry, {Dead} dead, {Removed} devices removed. CorrelationId={CorrelationId}",
            run.Routed,
            run.Skipped,
            run.Accepted,
            run.Retried,
            run.Dead,
            run.SubscriptionsRemoved,
            correlationId);
        foreach (var zone in delivery.UnknownTimeZones)
        {
            logger.Warning("Notification delivery routed studios with unknown time zone {TimeZone} in UTC. CorrelationId={CorrelationId}", zone, correlationId);
        }
    }
}
