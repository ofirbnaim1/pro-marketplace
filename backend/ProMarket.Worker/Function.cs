using System.Diagnostics.CodeAnalysis;
using Amazon.Lambda.Core;
using Amazon.Lambda.Serialization.SystemTextJson;
using Amazon.Lambda.SQSEvents;
using Serilog;
using Serilog.Formatting.Compact;
using ProMarket.Worker.Consumers;
using ProMarket.Worker.Consumers.Outbox;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Privacy.Application;
using ProMarket.Platform.Modules.Marketplace.Application;
using ProMarket.Platform.Modules.PlatformAdmin;
using ProMarket.Worker.Consumers.SmokeTest;
using ProMarket.Platform.Modules.Retention.Application;
using ProMarket.Platform.Modules.Notifications.Application;
using ProMarket.Platform.Modules.Notifications.Domain;
using ProMarket.Platform.Modules.Notifications.Infrastructure;
using ProMarket.Worker.Consumers.Notifications;
using ProMarket.Worker.Consumers.Retention;
using ProMarket.Worker.Consumers.Tripwire;
using ProMarket.Platform.Modules.Billing;
using ProMarket.Platform.Modules.Billing.Providers;
using ProMarket.Worker.Consumers.Billing;

[assembly: LambdaSerializer(typeof(DefaultLambdaJsonSerializer))]

namespace ProMarket.Worker;

/// <summary>
/// promarket-{env}-worker-outbox. A thin Lambda entry point (LLD section 8) for
/// the single work queue - all behavior lives in Consumers/SqsMessageDispatcher
/// and its per-message-type handlers so they stay unit-testable without a
/// Lambda runtime.
/// </summary>
[SuppressMessage("Design", "CA1716", Justification = "Class name is the deployed Lambda handler; infrastructure/lib/async/messaging-stack.ts references 'ProMarket.Worker.Function::FunctionHandler' by name.")]
public class Function
{
    private static readonly ILogger Logger = new LoggerConfiguration()
        .Enrich.FromLogContext()
        .Enrich.WithProperty("service", "promarket-worker-outbox")
        .WriteTo.Console(new RenderedCompactJsonFormatter())
        .CreateLogger();

    // Built on first use: the tripwire, retention and notification messages touch the database.
    // DATABASE_HOST, DATABASE_NAME and DATABASE_PLATFORM_PASSWORD_PARAMETER
    // come from the stack; ALARM_TOPIC_ARN only where alarms email the owner.
    private static readonly ConfiguredDataSourceProvider DataSources = new(Environment.GetEnvironmentVariable);

    // VAPID_PUBLIC_KEY_PARAMETER, VAPID_PRIVATE_KEY_PARAMETER and VAPID_SUBJECT come from the stack; until a person
    // writes the keys, push deliveries are skipped as channel_unavailable (docs/30 section 4.3).
    private static readonly VapidKeySource VapidKeys = new(Environment.GetEnvironmentVariable, needsPrivateKey: true);

    private static readonly HttpClient PushHttp = WebPushSender.CreateHttpClient();

    private readonly SqsMessageDispatcher _dispatcher = new(
        Logger,
        new Dictionary<string, IQueueMessageHandler>(StringComparer.Ordinal)
        {
            [MessageTypes.OutboxPublish] = new OutboxMessageHandler(Logger),
            [MessageTypes.SmokeTest] = new SmokeTestMessageHandler(Logger),
            [MessageTypes.TripwireCheck] = new TripwireMessageHandler(
                Logger,
                new HourlyBackupTripwire(DataSources),
                Environment.GetEnvironmentVariable("ALARM_TOPIC_ARN") is { Length: > 0 } topic ? new SnsOwnerAlert(topic) : null),
            [MessageTypes.RetentionDaily] = new RetentionMessageHandler(
                Logger,
                new RetentionJob(DataSources, TimeProvider.System, RetentionPolicy.Default),
                cancellationToken => DirectoryIndex.RebuildAsync(DataSources, TimeProvider.System, cancellationToken),
                cancellationToken => InquiryReviewRequests.IssueDueAsync(DataSources, TimeProvider.System, cancellationToken),
                new PrivacyRetentionJob(DataSources, TimeProvider.System, PrivacyRetentionPolicy.Default),
                LocalMediaSweep()),
            [MessageTypes.NotificationsDeliver] = new NotificationDeliveryMessageHandler(Logger, new NotificationDeliveryJob(DataSources, TimeProvider.System, PushSenderAsync, WhatsAppSenderAsync, WhatsAppLimits.From(Environment.GetEnvironmentVariable))),
            [MessageTypes.BillingDaily] = new BillingDailyMessageHandler(
                Logger,
                new BillingDailyJob(DataSources, PaymentProviders.FromConfiguration(Environment.GetEnvironmentVariable), new SqlLeadActivity(DataSources)),
                TimeProvider.System),
            [MessageTypes.NotificationsReminders] = new ReminderMessageHandler(
                Logger,
                new NotificationDeliveryJob(DataSources, TimeProvider.System, PushSenderAsync, WhatsAppSenderAsync, WhatsAppLimits.From(Environment.GetEnvironmentVariable)))
        });

    public Task<SQSBatchResponse> FunctionHandler(SQSEvent sqsEvent, ILambdaContext context)
        => _dispatcher.HandleAsync(sqsEvent, context);

    /// <summary>
    /// The file-system picture store's sweep, only when a local run names `MEDIA_LOCAL_DIRECTORY` outside Lambda (the
    /// API's local store, docs/local-run section 6); deployed pictures live in S3.
    /// </summary>
    private static LocalMediaOrphanSweep? LocalMediaSweep() =>
        Environment.GetEnvironmentVariable("MEDIA_LOCAL_DIRECTORY") is { Length: > 0 } root
        && string.IsNullOrEmpty(Environment.GetEnvironmentVariable("AWS_LAMBDA_FUNCTION_NAME"))
            ? new LocalMediaOrphanSweep(DataSources, TimeProvider.System, root)
            : null;

    /// <summary>
    /// WhatsApp notifications (docs/56 section 2.1, M-7): `WHATSAPP_NOTIFICATIONS=cloud` (billable, owner's approval,
    /// D-5) or `local` (log only, refused when deployed); off otherwise. Made once, on first use.
    /// </summary>
    private static readonly Lazy<IWhatsAppSender?> WhatsApp = new(() => WhatsAppChannelConfiguration.Create(
        Environment.GetEnvironmentVariable,
        new HttpClient { Timeout = TimeSpan.FromSeconds(10) },
        message => Logger.Warning("{WhatsApp:l}", message)));

    private static Task<IWhatsAppSender?> WhatsAppSenderAsync(CancellationToken cancellationToken) => Task.FromResult(WhatsApp.Value);

    private static async Task<IPushSender?> PushSenderAsync(CancellationToken cancellationToken) =>
        await VapidKeys.GetAsync(cancellationToken) is { } keys ? new WebPushSender(PushHttp, keys, TimeProvider.System) : null;
}
