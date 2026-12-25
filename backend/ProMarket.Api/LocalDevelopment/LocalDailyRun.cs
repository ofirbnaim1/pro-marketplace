using System.Net;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Billing;
using ProMarket.Platform.Modules.Privacy.Application;
using ProMarket.Platform.Modules.Retention.Application;

namespace ProMarket.Api.LocalDevelopment;

/// <summary>
/// Local development only (<see cref="LocalDevelopmentMode"/>, `PROMARKET_LOCAL_DAILY_RUN=true`): the Worker does not
/// run locally, so its daily jobs never ran under `pnpm dev:all`. `POST /local-dev/daily-run` runs, in the API process,
/// the same <see cref="DailyRun"/> the Worker runs for `retention.daily` (retention, privacy retention, the local picture
/// sweep, review requests after inquiries, rule R-7's pause, the directory rebuild) and then the `billing.daily` job,
/// and answers their counts. `pnpm dev:daily` calls it (docs/local-run/README.md).
/// <para>
/// The route exists only when the switch is on, the switch is refused at startup anywhere but an explicit
/// `PROMARKET_ENVIRONMENT=local` outside Lambda, and the route answers only callers on the loopback address.
/// </para>
/// </summary>
public static class LocalDailyRun
{
    public const string Route = "/local-dev/daily-run";

    /// <summary>The marker that the switch was on at startup (and was allowed).</summary>
    private sealed record Enabled(DateTimeOffset Since);

    public static IServiceCollection AddLocalDailyRun(this IServiceCollection services, IConfiguration configuration)
    {
        if (LocalDevelopmentMode.DailyRunEnabled(configuration))
        {
            services.AddSingleton(new Enabled(DateTimeOffset.UtcNow));
        }

        return services;
    }

    public static IEndpointRouteBuilder MapLocalDailyRun(this IEndpointRouteBuilder endpoints)
    {
        if (endpoints.ServiceProvider.GetService<Enabled>() is null)
        {
            return endpoints;
        }

        endpoints.MapPost(Route, RunAsync).AllowAnonymous().ExcludeFromDescription();
        return endpoints;
    }

    private static async Task<IResult> RunAsync(
        HttpContext httpContext, IDataSourceProvider dataSources, TimeProvider clock, BillingDailyJob billing, IConfiguration configuration)
    {
        if (httpContext.Connection.RemoteIpAddress is { } address && !IPAddress.IsLoopback(address))
        {
            return Results.StatusCode(StatusCodes.Status403Forbidden);
        }

        var cancellationToken = httpContext.RequestAborted;
        var sweep = LocalDevelopmentMode.MediaDirectoryOf(configuration) is { } root ? new LocalMediaOrphanSweep(dataSources, clock, root) : null;
        var daily = await DailyRun.Standard(dataSources, clock, sweep).RunAsync(cancellationToken);
        var billed = await billing.RunAsync(clock.GetUtcNow(), null, cancellationToken);
        return Results.Ok(new { retention = daily, billing = billed });
    }
}
