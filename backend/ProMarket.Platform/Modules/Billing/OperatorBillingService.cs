using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Billing.Domain;
using ProMarket.Platform.Modules.Billing.Providers;

namespace ProMarket.Platform.Modules.Billing;

/// <summary>One business's subscription in the operator's list. No personal data: the business, its plan and dates.</summary>
public sealed record OperatorSubscriptionView(
    Guid OrganizationId,
    string Slug,
    string BusinessName,
    string PlanKey,
    string PlanName,
    long PriceMinor,
    string State,
    DateTimeOffset? TrialEndsAt,
    DateTimeOffset? CurrentPeriodEnd,
    DateTimeOffset? GraceEndsAt,
    bool CancelAtPeriodEnd,
    string? PendingPlanKey,
    string Provider,
    bool HasPaymentMethod,
    int CreditMonths,
    bool Listed);

/// <summary>`renewal_due`: the period (or trial, or grace) ends now and the daily job runs for this business; `payment_succeeded` / `payment_failed`: a signed fake provider webhook.</summary>
public static class SimulatedBillingEvents
{
    public const string RenewalDue = "renewal_due";
    public const string PaymentSucceeded = "payment_succeeded";
    public const string PaymentFailed = "payment_failed";
}

/// <summary>
/// The operator's billing actions (docs/28 section 8, docs/51 section 2.3): the list of subscriptions, moving a business
/// to a plan, recording a manual payment (phase 1 takes payments by hand, docs/53 section 1), granting a free month,
/// running the daily job now, and, with the fake provider only, simulating a renewal or a provider event. Every action
/// is audited with the operator and the reason.
/// </summary>
public interface IOperatorBillingService
{
    Task<IReadOnlyList<OperatorSubscriptionView>> ListAsync(string? state, CancellationToken cancellationToken);

    Task<OperatorSubscriptionView> SetPlanAsync(OperatorContext caller, Guid organizationId, Guid planVersionId, string reason, CancellationToken cancellationToken);

    Task<OperatorSubscriptionView> RecordPaymentAsync(OperatorContext caller, Guid organizationId, long amountMinor, string method, string? reference, string reason, CancellationToken cancellationToken);

    Task<OperatorSubscriptionView> GrantCreditAsync(OperatorContext caller, Guid organizationId, string reason, CancellationToken cancellationToken);

    Task<BillingJobSummary> RunDailyJobAsync(OperatorContext caller, CancellationToken cancellationToken);

    Task<OperatorSubscriptionView> SimulateAsync(OperatorContext caller, Guid organizationId, string simulatedEvent, CancellationToken cancellationToken);
}

public sealed class OperatorBillingService(
    IDataSourceProvider dataSources,
    PaymentProviders providers,
    BillingDailyJob job,
    IBillingWebhooks webhooks,
    TimeProvider? clock = null) : IOperatorBillingService
{
    private readonly TimeProvider time = clock ?? TimeProvider.System;

    public async Task<IReadOnlyList<OperatorSubscriptionView>> ListAsync(string? state, CancellationToken cancellationToken)
    {
        if (state is not null && state is not (SubscriptionStates.Trialing or SubscriptionStates.Active or SubscriptionStates.PastDue or SubscriptionStates.Restricted or SubscriptionStates.Canceled))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "state.invalid", "Unknown subscription state.", "state");
        }

        await using var unitOfWork = await PlatformAsync(cancellationToken);
        return await ReadAsync(unitOfWork, null, state, cancellationToken);
    }

    public async Task<OperatorSubscriptionView> SetPlanAsync(OperatorContext caller, Guid organizationId, Guid planVersionId, string reason, CancellationToken cancellationToken)
    {
        var why = Reason(reason);
        await using var unitOfWork = await PlatformAsync(cancellationToken);
        var current = await LiveAsync(unitOfWork, organizationId, cancellationToken);
        var plan = await SubscriptionLedger.PlanAsync(unitOfWork, planVersionId, cancellationToken);
        if (plan.Key != Plans.Trial && !Plans.Sold.Contains(plan.Key))
        {
            // A retired plan (Team, migration 0140) stays only as invoice history.
            throw new DomainRuleViolationException(ViolationKind.Validation, "plan.not_found", "No such plan.", "planVersionId");
        }

        if (plan.Key == Plans.Trial && current.State != SubscriptionStates.Trialing)
        {
            throw new DomainRuleViolationException(ViolationKind.Conflict, "plan.trial_only", "The trial plan is for a new business's first month.");
        }

        if (plan.Key == Plans.Founders && current.PlanKey != Plans.Founders)
        {
            await SubscriptionLedger.CheckFoundersSeatAsync(unitOfWork, organizationId, cancellationToken);
        }

        // An operator's move takes effect now, without a charge; the new price applies from the next renewal.
        await SubscriptionLedger.SaveAsync(
            unitOfWork,
            current,
            current with { PlanVersionId = plan.VersionId, PlanKey = plan.Key, PriceMinor = plan.PriceMinor, PendingPlanVersionId = null },
            "plan_set_by_operator",
            Actor(caller),
            new { plan = plan.Key, reason = why },
            cancellationToken);
        return await CommitAndReadAsync(unitOfWork, organizationId, cancellationToken);
    }

    public async Task<OperatorSubscriptionView> RecordPaymentAsync(OperatorContext caller, Guid organizationId, long amountMinor, string method, string? reference, string reason, CancellationToken cancellationToken)
    {
        var why = Reason(reason);
        if (amountMinor is < 1 or > 10_000_000)
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "amountMinor.invalid", "Enter the amount in agorot.", "amountMinor");
        }

        if (method is not ("transfer" or "cash" or "check" or "other"))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "method.invalid", "Choose how it was paid.", "method");
        }

        if (reference is { Length: > 100 })
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "reference.invalid", "Use up to 100 characters.", "reference");
        }

        await using var unitOfWork = await PlatformAsync(cancellationToken);
        var current = await SubscriptionLedger.LockLiveAsync(unitOfWork, organizationId, cancellationToken);
        if (current is null)
        {
            // A canceled business that pays by hand starts again on the plan it last had (or Pro after a trial).
            var latest = await SubscriptionLedger.LatestAsync(unitOfWork, organizationId, cancellationToken)
                ?? throw new DomainRuleViolationException(ViolationKind.NotFound, "billing.not_found", "This business has no subscription.");
            var plan = latest.PlanKey == Plans.Trial ? await SubscriptionLedger.SoldPlanAsync(unitOfWork, Plans.Pro, cancellationToken) : await SubscriptionLedger.PlanAsync(unitOfWork, latest.PlanVersionId, cancellationToken);
            var now = time.GetUtcNow();
            var fresh = latest with
            {
                Id = Guid.CreateVersion7(),
                PlanVersionId = plan.VersionId,
                PlanKey = plan.Key,
                PriceMinor = plan.PriceMinor,
                State = SubscriptionStates.Active,
                TrialEndsAt = null,
                CurrentPeriodStart = now,
                CurrentPeriodEnd = now.AddMonths(1),
                GraceEndsAt = null,
                CancelAtPeriodEnd = false,
                PendingPlanVersionId = null,
                RetryCount = 0,
                NextRetryAt = null,
                RestrictedAt = null,
                CanceledAt = null
            };
            await SubscriptionLedger.SaveAsync(unitOfWork, null, fresh, "paid_manually", Actor(caller), new { method, reason = why }, cancellationToken);
            await SubscriptionLedger.InvoiceAsync(unitOfWork, fresh, plan.VersionId, "manual", "paid", amountMinor, fresh.CurrentPeriodStart, fresh.CurrentPeriodEnd, "manual", reference, null, null, null, cancellationToken);
        }
        else
        {
            var basis = current;
            if (current.PlanKey == Plans.Trial)
            {
                // Paying ends the trial: the business moves to Pro unless an operator set another plan first.
                var pro = await SubscriptionLedger.SoldPlanAsync(unitOfWork, Plans.Pro, cancellationToken);
                basis = current with { PendingPlanVersionId = current.PendingPlanVersionId ?? pro.VersionId };
            }

            await RenewalOutcomes.PaidAsync(unitOfWork, basis, "manual", amountMinor, reference, null, null, time.GetUtcNow(), Actor(caller), cancellationToken, "manual");
        }

        await AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(organizationId, "operator", caller.OperatorId, "billing.payment.recorded", "organization", organizationId, caller.CorrelationId, new { amountMinor, method, reason = why }),
            cancellationToken);
        return await CommitAndReadAsync(unitOfWork, organizationId, cancellationToken);
    }

    public async Task<OperatorSubscriptionView> GrantCreditAsync(OperatorContext caller, Guid organizationId, string reason, CancellationToken cancellationToken)
    {
        var why = Reason(reason);
        await using var unitOfWork = await PlatformAsync(cancellationToken);
        await LiveAsync(unitOfWork, organizationId, cancellationToken);
        var id = Guid.CreateVersion7();
        await using (var insert = unitOfWork.Command(
            "INSERT INTO billing.credits (organization_id, id, reason, note, created_by_operator, created_at) VALUES ($1, $2, 'operator', $3, $4, now())",
            organizationId, id, why, caller.OperatorId))
        {
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }

        await AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(organizationId, "operator", caller.OperatorId, "billing.credit.granted", "credit", id, caller.CorrelationId, new { reason = why }),
            cancellationToken);
        return await CommitAndReadAsync(unitOfWork, organizationId, cancellationToken);
    }

    public Task<BillingJobSummary> RunDailyJobAsync(OperatorContext caller, CancellationToken cancellationToken) =>
        job.RunAsync(time.GetUtcNow(), null, cancellationToken);

    public async Task<OperatorSubscriptionView> SimulateAsync(OperatorContext caller, Guid organizationId, string simulatedEvent, CancellationToken cancellationToken)
    {
        var fake = providers.Fake
            ?? throw new DomainRuleViolationException(ViolationKind.NotFound, "billing.simulation_unavailable", "Simulation works with the fake payment provider only.");
        var now = time.GetUtcNow();
        switch (simulatedEvent)
        {
            case SimulatedBillingEvents.RenewalDue:
                await using (var unitOfWork = await PlatformAsync(cancellationToken))
                {
                    var current = await LiveAsync(unitOfWork, organizationId, cancellationToken);
                    // Whatever ends next ends now; the daily job then does what it would do on that day.
                    var moved = current.State switch
                    {
                        SubscriptionStates.Trialing => current with { TrialEndsAt = now, CurrentPeriodEnd = now },
                        SubscriptionStates.PastDue => current.NextRetryAt is not null && current.RetryCount < SubscriptionRules.MaxRetries ? current with { NextRetryAt = now } : current with { GraceEndsAt = now },
                        SubscriptionStates.Restricted => current with { RestrictedAt = now - SubscriptionRules.RestrictedUntilCanceled },
                        _ => current with { CurrentPeriodEnd = now }
                    };
                    await SubscriptionLedger.SaveAsync(unitOfWork, current, moved, "simulated_time", Actor(caller), new { simulatedEvent }, cancellationToken);
                    await unitOfWork.CommitAsync(cancellationToken);
                }

                await job.RunAsync(now, organizationId, cancellationToken);
                break;

            case SimulatedBillingEvents.PaymentSucceeded:
            case SimulatedBillingEvents.PaymentFailed:
                var succeeded = simulatedEvent == SimulatedBillingEvents.PaymentSucceeded;
                var (body, signature) = fake.Sign(new FakeWebhookPayload(
                    $"evt_sim_{Guid.CreateVersion7():N}",
                    succeeded ? BillingEventTypes.PaymentSucceeded : BillingEventTypes.PaymentFailed,
                    OrganizationId: organizationId,
                    PaymentRef: succeeded ? $"fake_pay_sim_{Guid.CreateVersion7():N}" : null,
                    FailureCode: succeeded ? null : "card_declined"));
                await webhooks.ReceiveAsync(FakePaymentProvider.ProviderKey, new Dictionary<string, string> { [FakePaymentProvider.SignatureHeader] = signature }, body, cancellationToken);
                break;

            default:
                throw new DomainRuleViolationException(ViolationKind.Validation, "event.invalid", "Unknown simulated event.", "event");
        }

        await using var read = await PlatformAsync(cancellationToken);
        return (await ReadAsync(read, organizationId, null, cancellationToken)).Single();
    }

    private static async Task<SubscriptionRow> LiveAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken) =>
        await SubscriptionLedger.LockLiveAsync(unitOfWork, organizationId, cancellationToken)
        ?? throw new DomainRuleViolationException(ViolationKind.NotFound, "billing.not_found", "This business has no live subscription.");

    private static async Task<OperatorSubscriptionView> CommitAndReadAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken)
    {
        var view = (await ReadAsync(unitOfWork, organizationId, null, cancellationToken)).Single();
        await unitOfWork.CommitAsync(cancellationToken);
        return view;
    }

    private static async Task<List<OperatorSubscriptionView>> ReadAsync(UnitOfWork unitOfWork, Guid? organizationId, string? state, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            """
            SELECT DISTINCT ON (o.id) o.id, o.slug, o.display_name, p.key, p.display_name, v.price_minor, s.state, s.trial_ends_at, s.current_period_end,
                   s.grace_ends_at, s.cancel_at_period_end, pp.key, a.provider, a.payment_method_ref IS NOT NULL,
                   (SELECT count(*) FROM billing.credits c WHERE c.organization_id = o.id AND c.applied_at IS NULL)::int,
                   coalesce(b.listed, false)
            FROM organizations.organizations o
            JOIN billing.subscriptions s ON s.organization_id = o.id
            JOIN billing.plan_versions v ON v.id = s.plan_version_id
            JOIN billing.plans p ON p.id = v.plan_id
            LEFT JOIN billing.plan_versions pv ON pv.id = s.pending_plan_version_id
            LEFT JOIN billing.plans pp ON pp.id = pv.plan_id
            JOIN billing.billing_accounts a ON a.organization_id = o.id
            LEFT JOIN marketplace.businesses b ON b.organization_id = o.id
            WHERE ($1::uuid IS NULL OR o.id = $1)
            ORDER BY o.id, (s.state <> 'canceled') DESC, s.created_at DESC
            """,
            organizationId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var items = new List<OperatorSubscriptionView>();
        while (await reader.ReadAsync(cancellationToken))
        {
            DateTimeOffset? At(int i) => reader.IsDBNull(i) ? null : reader.GetFieldValue<DateTimeOffset>(i);
            var item = new OperatorSubscriptionView(
                reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.GetString(4), reader.GetInt64(5), reader.GetString(6),
                At(7), At(8), At(9), reader.GetBoolean(10), reader.IsDBNull(11) ? null : reader.GetString(11), reader.GetString(12), reader.GetBoolean(13),
                reader.GetInt32(14), reader.GetBoolean(15));
            if (state is null || item.State == state)
            {
                items.Add(item);
            }
        }

        if (organizationId is not null && items.Count == 0)
        {
            throw new DomainRuleViolationException(ViolationKind.NotFound, "billing.not_found", "This business has no subscription.");
        }

        // Businesses that need attention first, then by name.
        return [.. items.OrderBy(i => i.State switch { "past_due" => 0, "restricted" => 1, "trialing" => 2, "active" => 3, _ => 4 }).ThenBy(i => i.BusinessName, StringComparer.Ordinal)];
    }

    private static string Reason(string? reason)
    {
        var why = reason?.Trim() ?? string.Empty;
        if (why.Length is < 5 or > 500)
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "reason.invalid", "Say why, in 5 to 500 characters.", "reason");
        }

        return why;
    }

    private static BillingActor Actor(OperatorContext caller) => new("operator", caller.OperatorId, caller.CorrelationId);

    private Task<UnitOfWork> PlatformAsync(CancellationToken cancellationToken) =>
        UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
}
