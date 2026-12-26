using Amazon.S3;
using Amazon.Lambda.AspNetCoreServer.Hosting;
using Serilog;
using Serilog.Events;
using Serilog.Formatting.Compact;
using ProMarket.Api.Abuse;
using ProMarket.Api.DependencyInjection;
using ProMarket.Api.Endpoints;
using ProMarket.Api.LocalDevelopment;
using ProMarket.Platform.Modules.Media;
using ProMarket.Api.Middleware;
using Amazon.SQS;
using ProMarket.Api.Notifications;
using ProMarket.Platform.Modules.Notifications.Application;
using ProMarket.Platform.BuildingBlocks.Diagnostics;

// P-1 (board #445): the cold start's steps, from the process start to the end of the first request.
var mainStarted = DateTimeOffset.UtcNow;
ColdStart.Current.Record("init.runtime", ColdStart.ProcessStart(), mainStarted);

// Covers startup only. The host builds its own logger below and leaves this
// one alone, because a reloadable bootstrap logger can be frozen once per
// process and test hosts start in parallel in one process.
Log.Logger = new LoggerConfiguration()
    .Enrich.FromLogContext()
    .WriteTo.Console(new RenderedCompactJsonFormatter())
    .CreateLogger();

try
{
    var builder = WebApplication.CreateBuilder(args);

    // Runs as a normal Kestrel app locally; auto-detects the Lambda
    // environment and switches to the HTTP API v2 event source there.
    builder.Services.AddAWSLambdaHosting(LambdaEventSource.HttpApi);
    // No `Server: Kestrel` on local and test hosts (SEC-2): the server's name helps nobody but a scanner.
    builder.WebHost.ConfigureKestrel(options => options.AddServerHeader = false);

    builder.Host.UseSerilog(
        (context, _, configuration) => configuration
            .ReadFrom.Configuration(context.Configuration)
            // ASP.NET's "Request starting/finished" lines carry the query string, and a search term is a name, a
            // phone or an email (#541). Serilog's request line below logs the path, status and time only.
            .MinimumLevel.Override("Microsoft.AspNetCore.Hosting.Diagnostics", LogEventLevel.Warning)
            // PERF-1: routing, result and JSON lines ("Executing endpoint", "Setting HTTP status code", "Writing value of
            // type") were four Information lines a request, about 2 KB, on top of Serilog's one request line: CloudWatch
            // Logs ingestion is free for 5 GB a month only. Their warnings and errors still come through.
            .MinimumLevel.Override("Microsoft.AspNetCore", LogEventLevel.Warning)
            .Enrich.FromLogContext()
            .Enrich.WithProperty("service", "promarket-api")
            .Enrich.WithProperty("environment", Environment.GetEnvironmentVariable("PROMARKET_ENVIRONMENT") ?? "local")
            .WriteTo.Console(new RenderedCompactJsonFormatter()),
        preserveStaticLogger: true);

    builder.Services.AddProMarketApi();
    // Phone sign-in's code sender and session issuer (docs/56 section 3, M-6): off unless configured.
    builder.Services.AddPhoneSignIn(builder.Configuration);
    // Review links: the phone-hash pepper and rule R-4's verified phone (docs/55 section 8).
    builder.Services.AddReviewTrust(builder.Configuration);
    // WhatsApp notifications (docs/56 section 2.1, M-7): the opt-in and Meta's webhook; off unless configured.
    builder.Services.AddWhatsAppChannel(builder.Configuration);
    // Cloudflare Turnstile on the abuse-prone forms (OPS-1): fails closed when deployed without a secret.
    builder.Services.AddTurnstile(builder.Configuration);
    // Pictures (docs/33 section 6, D17): the environment's bucket when deployed; locally a folder when
    // MEDIA_LOCAL_DIRECTORY is set (PROMARKET_ENVIRONMENT=local only), otherwise none.
    IMediaStore mediaStore = new UnavailableMediaStore();
    if (builder.Configuration["MEDIA_BUCKET"] is { Length: > 0 } bucket)
    {
        mediaStore = new S3MediaStore(new AmazonS3Client(), bucket);
    }
    else if (LocalDevelopmentMode.MediaDirectoryOf(builder.Configuration) is { } mediaDirectory)
    {
        mediaStore = new LocalFileMediaStore(mediaDirectory, LocalDevelopmentMode.PublicBase(builder.Configuration));
    }

    builder.Services.AddSingleton(mediaStore);
    builder.Services.AddCognitoAuthentication(builder.Configuration);
    // Development only: a stand-in for the Cognito Hosted UI (PROMARKET_LOCAL_SIGN_IN, docs/local-run/README.md).
    builder.Services.AddLocalSignIn(builder.Configuration);
    // Development only: the Worker's daily jobs on demand (PROMARKET_LOCAL_DAILY_RUN, `pnpm dev:daily`).
    builder.Services.AddLocalDailyRun(builder.Configuration);

    var app = builder.Build();
    var hostBuilt = DateTimeOffset.UtcNow;
    ColdStart.Current.Record("init.host-build", mainStarted, hostBuilt);

    // Deployed, the work queue's URL is set and requests reach the worker at once; locally and in tests nothing
    // is sent (docs/30 section 8).
    if (app.Configuration["WORK_QUEUE_URL"] is { Length: > 0 } workQueueUrl)
    {
        var signal = new SqsNotificationSignal(new AmazonSQSClient(), workQueueUrl, app.Services.GetRequiredService<ILogger<SqsNotificationSignal>>());
        NotificationSignal.Send = signal.SendAsync;
    }

    app.UseMiddleware<ColdStartMiddleware>();
    // Where WebApplication would put it anyway (ahead of everything), but inside the timeline, so the first request's
    // endpoint and matcher building shows as `request.routing` (P-1).
    app.UseRouting();
    app.Use(ColdStartMiddleware.MarkAfterRouting);
    app.UseMiddleware<CorrelationIdMiddleware>();
    app.UseMiddleware<NoStoreByDefaultMiddleware>();
    app.UseMiddleware<SecurityHeadersMiddleware>();
    app.UseMediaLinks();
    // Outside the exception handler, so the request line has the status the caller got: a domain rule's 4xx was logged
    // as an error 500 when this sat inside it (SEC-2, docs/security/dast-2026-12.md). Unhandled exceptions are logged
    // with their stack by GlobalExceptionHandler.
    // Without an explicit logger, request events go to the static startup logger.
    // PERF-1: the request line also carries the marketplace's business event (MarketEvents), which the CloudWatch
    // metric filters count; nothing about a person.
    app.UseSerilogRequestLogging(options =>
    {
        options.Logger = app.Services.GetRequiredService<Serilog.ILogger>();
        options.EnrichDiagnosticContext = MarketEvents.Enrich;
    });
    app.UseExceptionHandler();
    app.Use(ColdStartMiddleware.MarkBeforeAuthentication);
    app.UseAuthentication();
    app.UseAuthorization();
    app.Use(ColdStartMiddleware.MarkAfterAuthorization);

    // The contract is public (contracts/openapi in a public repo); ArchitectureTests lists every anonymous route.
    app.MapOpenApi().AllowAnonymous();
    app.MapHealthEndpoints();
    app.MapAccountEndpoints();
    app.MapPhoneSignInEndpoints();
    app.MapOrganizationEndpoints();
    app.MapRoleEndpoints();
    app.MapOwnershipEndpoints();
    app.MapPeopleEndpoints();
    app.MapPeopleImportEndpoints();
    app.MapSupportEndpoints();
    app.MapTagsAndNotesEndpoints();
    app.MapMarketplaceEndpoints();
    app.MapFavoriteEndpoints();
    app.MapClientErrorEndpoints();
    app.MapReviewEndpoints();
    app.MapInquiryEndpoints();
    app.MapTrustEndpoints();
    app.MapConsentEndpoints();
    app.MapPersonLifecycleEndpoints();
    app.MapPrivacyEndpoints();
    app.MapMediaEndpoints();
    app.MapNotificationEndpoints();
    app.MapWhatsAppEndpoints();
    app.MapBillingEndpoints();
    app.MapInvitationEndpoints();
    app.MapPlatformEndpoints();
    app.MapOperatorMfaEndpoints();
    app.MapEndpointModules();
    // These map nothing unless the local development switches are on (LocalDevelopmentMode).
    app.MapLocalSignIn();
    LocalFileMediaStore.MapLocalMedia(app);
    app.MapLocalDailyRun();
    ColdStart.Current.Record("init.pipeline", hostBuilt, DateTimeOffset.UtcNow);
    ColdStartWarmUp.Start(app);

    await app.RunAsync();
}
finally
{
    await Log.CloseAndFlushAsync();
}

// Exposes the implicit Program class to ProMarket.UnitTests' WebApplicationFactory<Program>.
public partial class Program
{
    protected Program()
    {
    }
}

