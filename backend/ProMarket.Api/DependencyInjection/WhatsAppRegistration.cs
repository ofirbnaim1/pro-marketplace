using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Notifications.Application;
using ProMarket.Platform.Modules.Notifications.Infrastructure;

namespace ProMarket.Api.DependencyInjection;

/// <summary>
/// The API's side of the WhatsApp channel (docs/56 section 2.1, task M-7): whether to offer the opt-in
/// (`WHATSAPP_NOTIFICATIONS`, off by default), the consent service and Meta's webhook with its secrets. Sending is the
/// worker's. `WHATSAPP_NOTIFICATIONS=local` is refused in a deployed environment, as phone sign-in's local sender.
/// </summary>
public static class WhatsAppRegistration
{
    public static IServiceCollection AddWhatsAppChannel(this IServiceCollection services, IConfiguration configuration)
    {
        string? Setting(string key) => configuration[key];
        if (WhatsAppChannelConfiguration.Mode(Setting) == "local" && WhatsAppChannelConfiguration.IsDeployed(Setting))
        {
            throw new InvalidOperationException($"{WhatsAppChannelConfiguration.Setting}=local is for local development only and must not be set in a deployed environment.");
        }

        services.AddSingleton(new WhatsAppChannelState(WhatsAppChannelConfiguration.Enabled(Setting)));
        services.AddSingleton<IWhatsAppConsentService>(sp => new WhatsAppConsentService(
            sp.GetRequiredService<IDataSourceProvider>(), sp.GetRequiredService<WhatsAppChannelState>(), sp.GetRequiredService<TimeProvider>()));
        services.AddSingleton(new WhatsAppWebhookSecrets(Setting, ReviewTrustRegistration.IsDevelopment(configuration)));
        services.AddSingleton<IWhatsAppWebhooks>(sp => new WhatsAppWebhooks(
            sp.GetRequiredService<IDataSourceProvider>(), sp.GetRequiredService<WhatsAppWebhookSecrets>(), sp.GetRequiredService<TimeProvider>()));
        return services;
    }
}
