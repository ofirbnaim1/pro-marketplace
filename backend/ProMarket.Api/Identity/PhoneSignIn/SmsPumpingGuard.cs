using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.RateLimits;
using ProMarket.Platform.Modules.Identity.PhoneSignIn;

namespace ProMarket.Api.Identity.PhoneSignIn;

/// <summary>
/// The pumping guard of phone sign-in (OPS-1, docs/56 section 3.2): every code sent is a message somebody pays for, so
/// an attacker who makes the platform send to numbers he profits from (SMS pumping, "denial of wallet") is stopped
/// before the sender is reached, with or without a real provider behind it. It wraps <see cref="IPhoneSignInService"/>
/// and adds, in this order and all counted before anything is sent:
/// <list type="number">
///   <item>The manual kill switch (`PhoneSignIn:SendsDisabled=true`): 503 `phone_sign_in.unavailable`.</item>
///   <item>Israeli mobile numbers only (400 `phone.invalid`): no premium or foreign number can be reached.</item>
///   <item>Per address per day (`SendsPerIpPerDay`) and per number per day (`SendsPerPhonePerDay`): 429 `rate_limited`
///   with `Retry-After` to the next 00:00 UTC. The hourly limits of the service itself stay in force.</item>
///   <item>The day's send budget for everyone (`DailySendBudget`): past it, every send is refused until 00:00 UTC (503
///   `phone_sign_in.budget_exhausted`) and a warning is logged for the alarm filter. A flood from many addresses can
///   therefore stop sign-in for the day, which costs the owner a day of sign-ins instead of a bill.</item>
/// </list>
/// Refused tries count too, so a number or an address cannot be hammered under the cap. Checking a code is not a send
/// and passes straight through.
/// </summary>
public sealed class SmsPumpingGuard(
    IPhoneSignInService inner,
    IDailyCounter counter,
    PhoneSignInSettings settings,
    TimeProvider clock,
    Serilog.ILogger log) : IPhoneSignInService
{
    public async Task<PhoneChallengeView> StartAsync(string? phone, string? clientAddress, Guid? linkAccountId, string correlationId, CancellationToken cancellationToken)
    {
        if (settings.SendsDisabled)
        {
            throw Unavailable("phone_sign_in.unavailable", "Phone sign-in is not available right now.");
        }

        var e164 = IsraeliMobile.Normalize(phone);

        if (clientAddress is not null && await counter.HitAsync("phone.send.ip", clientAddress, cancellationToken) > settings.SendsPerIpPerDay)
        {
            throw TooMany();
        }

        if (await counter.HitAsync("phone.send.phone", e164, cancellationToken) > settings.SendsPerPhonePerDay)
        {
            throw TooMany();
        }

        // Only tries that passed the per-address and per-number caps use the day's budget, so one address cannot use it up alone.
        var today = await counter.HitAsync("phone.send.all", "all", cancellationToken);
        if (today > settings.DailySendBudget)
        {
            if (today == settings.DailySendBudget + 1)
            {
                log.Warning("SMS_BUDGET_EXHAUSTED: phone sign-in sent its {Budget} codes for the day; sends are refused until 00:00 UTC", settings.DailySendBudget);
            }

            throw Unavailable("phone_sign_in.budget_exhausted", "Phone sign-in is not available right now.");
        }

        return await inner.StartAsync(phone, clientAddress, linkAccountId, correlationId, cancellationToken);
    }

    public Task<PhoneVerified> VerifyAsync(Guid challengeId, string? code, string? clientAddress, Guid? linkAccountId, string correlationId, CancellationToken cancellationToken) =>
        inner.VerifyAsync(challengeId, code, clientAddress, linkAccountId, correlationId, cancellationToken);

    public Task LinkSignInAsync(Guid accountId, string issuer, string subject, CancellationToken cancellationToken) =>
        inner.LinkSignInAsync(accountId, issuer, subject, cancellationToken);

    private static DomainRuleViolationException Unavailable(string code, string message) =>
        new(ViolationKind.ServiceUnavailable, code, message);

    private DomainRuleViolationException TooMany()
    {
        var now = clock.GetUtcNow();
        var untilMidnight = DailyCounter.DayStart(now).AddDays(1) - now;
        return new DomainRuleViolationException(ViolationKind.TooManyRequests, "rate_limited", "Too many requests. Try again later.")
        {
            RetryAfter = untilMidnight > TimeSpan.Zero ? untilMidnight : TimeSpan.FromSeconds(1)
        };
    }
}
