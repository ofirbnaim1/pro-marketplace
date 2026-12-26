using ProMarket.Api.Identity.PhoneSignIn;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.RateLimits;
using ProMarket.Platform.Modules.Identity.Application;
using ProMarket.Platform.Modules.Identity.PhoneSignIn;

namespace ProMarket.Api.DependencyInjection;

/// <summary>
/// Phone sign-in's adapters (docs/56 section 3), chosen by configuration:
/// <list type="bullet">
///   <item>`PROMARKET_LOCAL_PHONE_SIGN_IN=true`: local development. Codes go to the API's log
///   (<see cref="LocalCodeSender"/>), the API signs the session tokens (<see cref="LocalPhoneSessionIssuer"/>) and the
///   code key may live in memory. Refused in a deployed environment.</item>
///   <item>`PHONE_CODE_SENDER=whatsapp`: the WhatsApp Cloud API sender (billable, off by default; owner's approval).</item>
///   <item>Otherwise phone sign-in is off: its routes answer 503 `phone_sign_in.unavailable`.</item>
/// </list>
/// </summary>
public static class PhoneSignInRegistration
{
    public const string LocalSwitch = "PROMARKET_LOCAL_PHONE_SIGN_IN";

    public static IServiceCollection AddPhoneSignIn(this IServiceCollection services, IConfiguration configuration)
    {
        var local = bool.TryParse(configuration[LocalSwitch], out var on) && on;
        if (local && IsDeployed(configuration))
        {
            throw new InvalidOperationException($"{LocalSwitch} is for local development only and must not be set in a deployed environment.");
        }

        services.AddSingleton(PhoneSignInSettings.From(key => configuration[key]));
        services.AddSingleton(new PhoneSignInKey(key => configuration[key], allowEphemeral: local));

        var sender = configuration["PHONE_CODE_SENDER"]?.Trim().ToLowerInvariant();
        if (sender == "whatsapp")
        {
            services.AddSingleton(WhatsAppCloudSettings.From(configuration));
            services.AddHttpClient<WhatsAppCloudCodeSender>(client => client.Timeout = TimeSpan.FromSeconds(10));
            services.AddSingleton<IOneTimeCodeSender>(sp => sp.GetRequiredService<WhatsAppCloudCodeSender>());
        }
        else if (local || sender == "local")
        {
            if (IsDeployed(configuration))
            {
                throw new InvalidOperationException("PHONE_CODE_SENDER=local writes codes to the log and is for local development only.");
            }

            services.AddSingleton<LocalCodeSender>();
            services.AddSingleton<IOneTimeCodeSender>(sp => sp.GetRequiredService<LocalCodeSender>());
        }
        else
        {
            services.AddSingleton<IOneTimeCodeSender, DisabledCodeSender>();
        }

        if (local)
        {
            var keyFile = configuration["PHONE_SIGN_IN_LOCAL_KEY_FILE"] is { Length: > 0 } file ? file : LocalPhoneSessionIssuer.DefaultKeyFile();
            services.AddSingleton<IPhoneSessionIssuer>(sp => new LocalPhoneSessionIssuer(keyFile, sp.GetRequiredService<TimeProvider>()));
        }
        else
        {
            services.AddSingleton<IPhoneSessionIssuer, UnavailablePhoneSessionIssuer>();
        }

        services.AddSingleton(sp => sp.GetRequiredService<IPhoneSessionIssuer>().Validation is { } validation
            ? new PhoneSignInIssuers(new HashSet<string>(StringComparer.Ordinal) { validation.Issuer })
            : PhoneSignInIssuers.None);
        // OPS-1: the pumping guard sits in front of the service, so a send is capped per day before it can be billed.
        services.AddSingleton<PhoneSignInService>();
        services.AddSingleton<IDailyCounter>(sp => new DailyCounter(sp.GetRequiredService<IDataSourceProvider>(), sp.GetRequiredService<TimeProvider>()));
        services.AddSingleton<IPhoneSignInService>(sp => new SmsPumpingGuard(
            sp.GetRequiredService<PhoneSignInService>(),
            sp.GetRequiredService<IDailyCounter>(),
            sp.GetRequiredService<PhoneSignInSettings>(),
            sp.GetRequiredService<TimeProvider>(),
            sp.GetRequiredService<Serilog.ILogger>()));
        return services;
    }

    /// <summary>On Lambda, or with an environment name other than `local` (dev, staging, prod).</summary>
    public static bool IsDeployed(IConfiguration configuration) =>
        configuration["AWS_LAMBDA_FUNCTION_NAME"] is { Length: > 0 }
        || (configuration["PROMARKET_ENVIRONMENT"] is { Length: > 0 } name && !string.Equals(name, "local", StringComparison.OrdinalIgnoreCase));
}
