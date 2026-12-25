using ProMarket.Api.Identity.PhoneSignIn;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Identity.PhoneSignIn;
using ProMarket.Platform.Modules.Marketplace.Application;
using ProMarket.Platform.Modules.Marketplace.Infrastructure;

namespace ProMarket.Api.DependencyInjection;

/// <summary>
/// How review links check their writer (docs/55 section 8):
/// <list type="bullet">
///   <item>The phone-hash pepper (<see cref="ReviewPhonePepper"/>, SEC-1 F-7): SSM by
///   `REVIEW_PHONE_PEPPER_PARAMETER` when deployed; `REVIEW_PHONE_PEPPER` or a fixed development value only in local runs
///   and tests (`PROMARKET_ENVIRONMENT` `local`, `test` or unset, never on Lambda).</item>
///   <item>Rule R-4 (SEC-1 F-4, decided by the owner 2026-12-25): `REVIEWS_REQUIRE_VERIFIED_PHONE=true` accepts only the
///   account's phone verified by a code, `false` also a typed number. Unset, it follows phone sign-in: required wherever
///   phone sign-in can send codes and issue sessions, the typed fallback where it answers 503.</item>
/// </list>
/// </summary>
public static class ReviewTrustRegistration
{
    public const string RequireVerifiedPhoneSwitch = "REVIEWS_REQUIRE_VERIFIED_PHONE";

    public static IServiceCollection AddReviewTrust(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddSingleton(new ReviewPhonePepper(key => configuration[key], IsDevelopment(configuration)));
        services.AddSingleton<IReviewService>(sp => new ReviewService(
            sp.GetRequiredService<IDataSourceProvider>(),
            sp.GetRequiredService<ReviewPhonePepper>(),
            PhoneCheck(configuration, sp.GetRequiredService<IPhoneSessionIssuer>(), sp.GetRequiredService<IOneTimeCodeSender>())));
        return services;
    }

    /// <summary>The explicit switch, else verified-only exactly when phone sign-in works in this environment.</summary>
    public static ReviewPhoneCheck PhoneCheck(IConfiguration configuration, IPhoneSessionIssuer issuer, IOneTimeCodeSender sender)
    {
        if (bool.TryParse(configuration[RequireVerifiedPhoneSwitch], out var required))
        {
            return required ? ReviewPhoneCheck.VerifiedOnly : ReviewPhoneCheck.TypedAllowed;
        }

        var phoneSignInOn = issuer is not UnavailablePhoneSessionIssuer && sender is not DisabledCodeSender;
        return phoneSignInOn ? ReviewPhoneCheck.VerifiedOnly : ReviewPhoneCheck.TypedAllowed;
    }

    /// <summary>A local run or a test host: never Lambda, and the environment named `local`, `test` or not at all.</summary>
    public static bool IsDevelopment(IConfiguration configuration) =>
        configuration["AWS_LAMBDA_FUNCTION_NAME"] is null or ""
        && configuration["PROMARKET_ENVIRONMENT"] is null or "" or "local" or "test";
}
