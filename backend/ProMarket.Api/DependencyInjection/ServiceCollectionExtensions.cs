using ProMarket.Api.Endpoints;
using ProMarket.Api.ErrorHandling;
using ProMarket.Api.Identity;
using ProMarket.Api.Tenancy;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.RateLimits;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Identity.Application;
using ProMarket.Platform.Modules.Identity.Infrastructure;
using ProMarket.Platform.Modules.Notifications.Application;
using ProMarket.Platform.Modules.Notifications.Infrastructure;
using ProMarket.Platform.Modules.Organizations.Application;
using ProMarket.Platform.Modules.Billing;
using ProMarket.Platform.Modules.Marketing;
using ProMarket.Platform.Modules.Marketplace.Application;
using ProMarket.Platform.Modules.Media;
using ProMarket.Platform.Modules.People.Application;
using ProMarket.Platform.Modules.People.Infrastructure;
using ProMarket.Platform.Modules.Scheduling.Application;
using ProMarket.Platform.Modules.Organizations.Infrastructure;
using ProMarket.Platform.Modules.PlatformAdmin;
using ProMarket.Platform.Modules.Support;

namespace ProMarket.Api.DependencyInjection;

public static class ServiceCollectionExtensions
{
    public static IServiceCollection AddProMarketApi(this IServiceCollection services)
    {
        // Order matters: the first handler that returns true answers.
        services.AddExceptionHandler<DomainRuleViolationHandler>();
        services.AddExceptionHandler<GlobalExceptionHandler>();
        services.AddProblemDetails();
        services.AddOpenApi();

        services.AddSingleton<IDataSourceProvider>(sp =>
        {
            var configuration = sp.GetRequiredService<IConfiguration>();
            return new ConfiguredDataSourceProvider(key => configuration[key]);
        });
        services.AddSingleton<IAccountDirectory, AccountDirectory>();
        services.AddSingleton<IMembershipDirectory, MembershipDirectory>();
        services.AddSingleton<ICognitoUserReader, CognitoUserReader>();
        services.AddSingleton<IAccountService, AccountService>();
        services.AddSingleton<ICognitoUserDeleter, CognitoUserDeleter>();
        services.AddSingleton<IAccountDeletionService, AccountDeletionService>();
        services.AddSingleton<IAccountProfiles, AccountProfiles>();
        services.AddSingleton<IOrganizationService, OrganizationService>();
        services.AddSingleton<IBrandService, BrandService>();
        services.AddSingleton<IPublicStudioDirectory, PublicStudioDirectory>();
        services.AddSingleton<IPublicPageService, PublicPageService>();
        services.AddSingleton<IPublicStudioReads, PublicStudioReads>();
        services.AddSingleton<IPublicJoinService, PublicJoinService>();
        services.AddSingleton<IMarketingLinkService, MarketingLinkService>();
        services.AddSingleton<IMemberMarketingService, MemberMarketingService>();
        services.AddSingleton<IMemberService, MemberService>();
        services.AddSingleton<IOwnershipService, OwnershipService>();
        services.AddSingleton<IPeopleService, PeopleService>();
        services.AddSingleton<IPeopleImportService, PeopleImportService>();
        services.AddSingleton<IPassImportService, PassImportService>();
        services.AddSingleton<IPeopleTagsAndNotesService, PeopleTagsAndNotesService>();
        services.AddSingleton<IMarketplaceReferenceData, MarketplaceReferenceData>();
        services.AddSingleton<IMarketplaceService, MarketplaceService>();
        services.AddSingleton<IPublicBusinessPages, PublicBusinessPages>();
        services.AddSingleton<ITimetableService, TimetableService>();
        services.AddSingleton<IPassService, PassService>();
        services.AddSingleton<IBillingService, BillingService>();
        services.AddSingleton<BookingService>();
        services.AddSingleton<IBookingService>(provider => provider.GetRequiredService<BookingService>());
        services.AddSingleton<IClassService>(provider => provider.GetRequiredService<BookingService>());
        services.AddSingleton<ISpotService>(provider => provider.GetRequiredService<BookingService>());
        services.AddSingleton<ICheckinService>(provider => provider.GetRequiredService<BookingService>());
        services.AddSingleton<IBuddyService, BuddyService>();
        services.AddSingleton<IMediaService, MediaService>();
        services.AddSingleton<IInstructorService, InstructorService>();
        services.AddSingleton<IInsightService, InsightService>();
        services.AddSingleton<ISessionMessageService>(provider => provider.GetRequiredService<BookingService>());
        services.AddSingleton<IBookingCalendarService>(provider => provider.GetRequiredService<BookingService>());
        services.AddSingleton<IStudioSettingsService, StudioSettingsService>();
        services.AddSingleton<IProgressService, ProgressService>();
        services.AddSingleton<IReportService, ReportService>();
        services.AddSingleton<INotificationPreferencesService, NotificationPreferencesService>();
        services.AddSingleton<INotificationTemplateService, NotificationTemplateService>();
        services.AddSingleton<IAnnouncementService, AnnouncementService>();
        services.AddSingleton<IDeliveryLogService, DeliveryLogService>();
        services.AddSingleton<IPushSubscriptionService, PushSubscriptionService>();
        services.AddSingleton(sp => new VapidKeySource(key => sp.GetRequiredService<IConfiguration>()[key], needsPrivateKey: false));
        services.AddSingleton(sp => new SupportContactSource(key => sp.GetRequiredService<IConfiguration>()[key]));
        services.AddSingleton<IConsentService, ConsentService>();
        services.AddSingleton<IHealthDataKeys>(sp => new HealthDataKeys(key => sp.GetRequiredService<IConfiguration>()[key]));
        services.AddSingleton<IHealthDeclarationService, HealthDeclarationService>();
        services.AddSingleton<IPersonLifecycleService, PersonLifecycleService>();
        services.AddSingleton<IAttemptLimiter, AttemptLimiter>();
        services.AddSingleton<IClientRateLimiter, ClientRateLimiter>();
        services.AddSingleton(sp => ClientRateLimits.From(key => sp.GetRequiredService<IConfiguration>()[key]));
        services.AddSingleton<IInvitationService, InvitationService>();
        services.AddSingleton<IJoinLinkService, JoinLinkService>();
        services.AddSingleton<AppLinks>();
        services.AddSingleton<PlatformService>();
        services.AddSingleton<IPlatformService>(sp => sp.GetRequiredService<PlatformService>());
        services.AddSingleton<IOperatorDirectory>(sp => sp.GetRequiredService<PlatformService>());
        services.AddSingleton<IAuditService, AuditService>();
        services.AddScoped<OperatorRouteFilter>();
        services.AddSingleton(TimeProvider.System);
        services.AddScoped<TenantRouteFilter>();
        services.AddSingleton(sp => OwnerMfaPolicy.From(sp.GetRequiredService<IConfiguration>()));

        return services;
    }

    /// <summary>Maps every <see cref="IEndpointModule"/> registered in DI.</summary>
    public static IEndpointRouteBuilder MapEndpointModules(this IEndpointRouteBuilder endpoints)
    {
        foreach (var module in endpoints.ServiceProvider.GetServices<IEndpointModule>())
        {
            module.Map(endpoints);
        }

        return endpoints;
    }
}
