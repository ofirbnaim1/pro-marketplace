using ProMarket.Api.Endpoints;
using ProMarket.Api.ErrorHandling;
using ProMarket.Api.Identity;
using ProMarket.Api.Tenancy;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.RateLimits;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Privacy.Application;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Identity.Application;
using ProMarket.Platform.Modules.Identity.Infrastructure;
using ProMarket.Platform.Modules.Notifications.Application;
using ProMarket.Platform.Modules.Notifications.Infrastructure;
using ProMarket.Platform.Modules.Organizations.Application;
using ProMarket.Platform.Modules.Billing;
using ProMarket.Platform.Modules.Billing.Providers;
using ProMarket.Platform.Modules.Marketplace.Application;
using ProMarket.Platform.Modules.Marketplace.Domain;
using ProMarket.Platform.Modules.Marketplace.Infrastructure;
using ProMarket.Platform.Modules.Media;
using ProMarket.Platform.Modules.People.Application;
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
        services.AddSingleton<ICustomerDataExport, CustomerDataExport>();
        services.AddSingleton<IBusinessDataExport, BusinessDataExport>();
        services.AddSingleton<ITermsAcceptanceService>(sp => new TermsAcceptanceService(sp.GetRequiredService<IDataSourceProvider>(), sp.GetRequiredService<TimeProvider>()));
        services.AddSingleton<IAccountProfiles, AccountProfiles>();
        services.AddSingleton<IOrganizationService, OrganizationService>();
        services.AddSingleton<IMemberService, MemberService>();
        services.AddSingleton<IOwnershipService, OwnershipService>();
        services.AddSingleton<IPeopleService, PeopleService>();
        services.AddSingleton<IPeopleImportService, PeopleImportService>();
        services.AddSingleton<IPeopleTagsAndNotesService, PeopleTagsAndNotesService>();
        services.AddSingleton<IMarketplaceReferenceData, MarketplaceReferenceData>();
        services.AddSingleton<IMarketplaceService, MarketplaceService>();
        // IReviewService: ReviewTrustRegistration.AddReviewTrust, which needs the configuration.
        services.AddSingleton<IReviewModerationService>(sp => new ReviewModerationService(sp.GetRequiredService<IDataSourceProvider>()));
        services.AddSingleton<IVerificationDataKeys>(sp => new VerificationDataKeys(key => sp.GetRequiredService<IConfiguration>()[key]));
        services.AddSingleton<IVerificationService>(sp => new VerificationService(sp.GetRequiredService<IDataSourceProvider>(), sp.GetRequiredService<IVerificationDataKeys>()));
        // Complaints and licences (task TRUST-1).
        services.AddSingleton<IComplaintService>(sp => new ComplaintService(sp.GetRequiredService<IDataSourceProvider>(), sp.GetRequiredService<TimeProvider>()));
        services.AddSingleton<ILicenceService>(sp => new LicenceService(sp.GetRequiredService<IDataSourceProvider>(), sp.GetRequiredService<IVerificationDataKeys>(), sp.GetRequiredService<TimeProvider>()));
        services.AddSingleton<IPublicBusinessPages, PublicBusinessPages>();
        services.AddSingleton<IPublicDirectory, PublicDirectory>();
        services.AddSingleton<IBusinessContactService, BusinessContactService>();
        services.AddSingleton<IContactClicks, ContactClicks>();
        services.AddSingleton<IFavoriteService, FavoriteService>();
        // Photos in the chat (task INQ-2): INQUIRY_PHOTOS_PER_MESSAGE, default 5.
        services.AddSingleton(sp => InquiryPhotoLimits.From(key => sp.GetRequiredService<IConfiguration>()[key]));
        services.AddSingleton<IInquiryPhotoService, InquiryPhotoService>();
        services.AddSingleton<InquiryService>();
        services.AddSingleton<IInquiryService>(sp => sp.GetRequiredService<InquiryService>());
        services.AddSingleton<IInquiryFacts>(sp => sp.GetRequiredService<InquiryService>());
        // Payments (docs/53 section 5, D-4): the fake provider locally and on dev, Grow and PayPlus written but off.
        services.AddSingleton(sp => PaymentProviders.FromConfiguration(key => sp.GetRequiredService<IConfiguration>()[key]));
        services.AddSingleton<IBillingService>(sp => new BillingService(sp.GetRequiredService<IDataSourceProvider>(), sp.GetRequiredService<PaymentProviders>(), sp.GetRequiredService<TimeProvider>()));
        services.AddSingleton<IBillingWebhooks>(sp => new BillingWebhooks(sp.GetRequiredService<IDataSourceProvider>(), sp.GetRequiredService<PaymentProviders>(), sp.GetRequiredService<TimeProvider>()));
        services.AddSingleton<ILeadActivity, SqlLeadActivity>();
        services.AddSingleton(sp => new BillingDailyJob(sp.GetRequiredService<IDataSourceProvider>(), sp.GetRequiredService<PaymentProviders>(), sp.GetRequiredService<ILeadActivity>()));
        services.AddSingleton<IOperatorBillingService>(sp => new OperatorBillingService(
            sp.GetRequiredService<IDataSourceProvider>(), sp.GetRequiredService<PaymentProviders>(), sp.GetRequiredService<BillingDailyJob>(),
            sp.GetRequiredService<IBillingWebhooks>(), sp.GetRequiredService<TimeProvider>()));
        services.AddSingleton<IMediaService, MediaService>();
        services.AddSingleton<IInboxService, InboxService>();
        services.AddSingleton<INotificationPreferencesService, NotificationPreferencesService>();
        services.AddSingleton<IAccountNotificationService, AccountNotificationService>();
        services.AddSingleton<INotificationTemplateService, NotificationTemplateService>();
        services.AddSingleton<IAnnouncementService, AnnouncementService>();
        services.AddSingleton<IDeliveryLogService, DeliveryLogService>();
        services.AddSingleton<IPushSubscriptionService, PushSubscriptionService>();
        services.AddSingleton(sp => new VapidKeySource(key => sp.GetRequiredService<IConfiguration>()[key], needsPrivateKey: false));
        services.AddSingleton(sp => new SupportContactSource(key => sp.GetRequiredService<IConfiguration>()[key]));
        services.AddSingleton<IConsentService, ConsentService>();
        services.AddSingleton<IPersonLifecycleService, PersonLifecycleService>();
        services.AddSingleton<IAttemptLimiter, AttemptLimiter>();
        services.AddSingleton<IClientRateLimiter, ClientRateLimiter>();
        services.AddSingleton<IInvitationService, InvitationService>();
        services.AddSingleton<IJoinLinkService, JoinLinkService>();
        services.AddSingleton<AppLinks>();
        services.AddSingleton<PlatformService>();
        services.AddSingleton<IPlatformService>(sp => sp.GetRequiredService<PlatformService>());
        services.AddSingleton<IOperatorDirectory>(sp => sp.GetRequiredService<PlatformService>());
        services.AddSingleton<IAuditService, AuditService>();
        services.AddSingleton<IOperatorMfaService>(sp => new OperatorMfaService(sp.GetRequiredService<IDataSourceProvider>(), sp.GetRequiredService<IVerificationDataKeys>(), sp.GetRequiredService<TimeProvider>()));
        services.AddSingleton<IOperatorAccessLog, OperatorAccessLog>();
        services.AddSingleton(sp => OperatorMfaPolicy.From(sp.GetRequiredService<IConfiguration>()));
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
