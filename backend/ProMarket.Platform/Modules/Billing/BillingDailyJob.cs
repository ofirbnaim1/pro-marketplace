using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Billing.Domain;
using ProMarket.Platform.Modules.Billing.Providers;

namespace ProMarket.Platform.Modules.Billing;

/// <summary>How many relevant inquiries a business received in a period (the lead guarantee, docs/53 section 4).</summary>
public interface ILeadActivity
{
    /// <summary>Inquiries in one of the business's listed trades and cities; null when inquiries are not available to count.</summary>
    Task<long?> CountInquiriesAsync(Guid organizationId, DateTimeOffset periodStart, DateTimeOffset periodEnd, CancellationToken cancellationToken);
}

/// <summary>
/// Counts `marketplace.inquiries` (task M-5) as the platform role (the daily job's only role; migration 0109 grants the
/// columns it needs when the table exists). Returns null when the table or the grant is missing: no inquiry data means
/// no guarantee decision, never a free month by default.
/// </summary>
public sealed class SqlLeadActivity(IDataSourceProvider dataSources) : ILeadActivity
{
    public async Task<long?> CountInquiriesAsync(Guid organizationId, DateTimeOffset periodStart, DateTimeOffset periodEnd, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        await using (var readable = unitOfWork.Command(
            "SELECT CASE WHEN to_regclass('marketplace.inquiries') IS NULL THEN false ELSE has_column_privilege('marketplace.inquiries', 'created_at', 'SELECT') END"))
        {
            if (!(bool)(await readable.ExecuteScalarAsync(cancellationToken))!)
            {
                return null;
            }
        }

        await using var count = unitOfWork.Command(
            """
            SELECT count(*) FROM marketplace.inquiries i
            WHERE i.organization_id = $1 AND i.created_at >= $2 AND i.created_at < $3
              AND i.trade_id IN (SELECT trade_id FROM marketplace.business_trades WHERE organization_id = $1)
              AND i.city_id IN (SELECT city_id FROM marketplace.business_cities WHERE organization_id = $1)
            """,
            organizationId, periodStart, periodEnd);
        return (long)(await count.ExecuteScalarAsync(cancellationToken))!;
    }
}

public sealed record BillingJobSummary(int Renewed, int Credited, int Failed, int Restricted, int Canceled, int GuaranteesGranted);

/// <summary>
/// The daily billing job (docs/28 section 4, docs/53 sections 3 and 4; Tempo Scheduler pattern, $0): trial ends,
/// renewals on the saved payment method, retries while `past_due`, restriction after the 7 days of grace (R-2),
/// cancellation at the end of the period, and the lead guarantee at each paid renewal. Every subscription is handled in
/// its own transaction; running it twice on the same day changes nothing the second time.
/// </summary>
public sealed class BillingDailyJob(IDataSourceProvider dataSources, PaymentProviders providers, ILeadActivity leads)
{
    public async Task<BillingJobSummary> RunAsync(DateTimeOffset now, Guid? organizationId, CancellationToken cancellationToken)
    {
        var due = new List<Guid>();
        await using (var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken))
        await using (var command = unitOfWork.Command(
            """
            SELECT organization_id FROM billing.subscriptions
            WHERE state <> 'canceled' AND ($2::uuid IS NULL OR organization_id = $2)
              AND (trial_ends_at <= $1 OR current_period_end <= $1 OR grace_ends_at <= $1 OR next_retry_at <= $1 OR restricted_at <= $1 - interval '90 days')
            ORDER BY organization_id
            """,
            now, organizationId))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                due.Add(reader.GetGuid(0));
            }
        }

        int renewed = 0, credited = 0, failed = 0, restricted = 0, canceled = 0, guarantees = 0;
        foreach (var id in due)
        {
            var result = await RunOneAsync(id, now, cancellationToken);
            renewed += result == "renewed" ? 1 : 0;
            credited += result is "credited" or "guaranteed" ? 1 : 0;
            guarantees += result == "guaranteed" ? 1 : 0;
            failed += result == "failed" ? 1 : 0;
            restricted += result == "restricted" ? 1 : 0;
            canceled += result == "canceled" ? 1 : 0;
        }

        return new BillingJobSummary(renewed, credited, failed, restricted, canceled, guarantees);
    }

    private async Task<string> RunOneAsync(Guid organizationId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        var actor = BillingActor.System($"billing-daily:{now:yyyy-MM-dd}");
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        var row = await SubscriptionLedger.LockLiveAsync(unitOfWork, organizationId, cancellationToken);
        if (row is null)
        {
            return "none";
        }

        string result;
        switch (SubscriptionRules.Due(row.Due, now))
        {
            case DueStep.Cancel:
                await SubscriptionLedger.SaveAsync(
                    unitOfWork, row, row with { State = SubscriptionStates.Canceled, CanceledAt = now, PendingPlanVersionId = null, NextRetryAt = null }, "canceled", actor, null, cancellationToken);
                if (providers.Find(row.AccountProvider) is { } provider)
                {
                    await provider.CancelAsync(null, cancellationToken);
                }

                result = "canceled";
                break;

            case DueStep.Restrict:
                await SubscriptionLedger.SaveAsync(
                    unitOfWork, row, row with { State = SubscriptionStates.Restricted, RestrictedAt = now, NextRetryAt = null }, row.State == SubscriptionStates.Trialing ? "trial_ended" : "restricted", actor, null, cancellationToken);
                result = "restricted";
                break;

            case DueStep.Renew:
                var guaranteed = await LeadGuaranteeAsync(unitOfWork, row, actor, cancellationToken);
                result = await RenewAsync(unitOfWork, row, now, actor, cancellationToken);
                if (guaranteed && result == "credited")
                {
                    result = "guaranteed";
                }

                break;

            case DueStep.Retry:
                result = await ChargeAsync(unitOfWork, row, now, actor, cancellationToken);
                break;

            default:
                return "none";
        }

        await unitOfWork.CommitAsync(cancellationToken);
        return result;
    }

    /// <summary>
    /// docs/53 section 4: a paid, listed business that received no relevant inquiry during the period that just ended
    /// gets a one-month credit, once per period, with an audit entry and an in-app notice to its owners.
    /// </summary>
    private async Task<bool> LeadGuaranteeAsync(UnitOfWork unitOfWork, SubscriptionRow row, BillingActor actor, CancellationToken cancellationToken)
    {
        if (row.PriceMinor == 0 || row.CurrentPeriodStart is not { } from || row.CurrentPeriodEnd is not { } to)
        {
            return false;
        }

        await using (var listed = unitOfWork.Command("SELECT coalesce((SELECT listed FROM marketplace.businesses WHERE organization_id = $1), false)", row.OrganizationId))
        {
            if (!(bool)(await listed.ExecuteScalarAsync(cancellationToken))!)
            {
                return false;
            }
        }

        if (await leads.CountInquiriesAsync(row.OrganizationId, from, to, cancellationToken) is not 0L)
        {
            return false;
        }

        var creditId = Guid.CreateVersion7();
        await using (var insert = unitOfWork.Command(
            """
            INSERT INTO billing.credits (organization_id, id, reason, source_period_start, source_period_end, created_at)
            VALUES ($1, $2, 'lead_guarantee', $3, $4, now())
            ON CONFLICT (organization_id, source_period_end) WHERE reason = 'lead_guarantee' DO NOTHING
            """,
            row.OrganizationId, creditId, from, to))
        {
            if (await insert.ExecuteNonQueryAsync(cancellationToken) == 0)
            {
                return false;
            }
        }

        await AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(row.OrganizationId, "system", null, "billing.lead_guarantee.granted", "credit", creditId, actor.CorrelationId, new { periodStart = from, periodEnd = to }),
            cancellationToken);
        await using (var notice = unitOfWork.Command(
            """
            INSERT INTO notifications.inbox_items (organization_id, id, person_id, kind, data, created_at, title, body)
            SELECT m.organization_id, gen_random_uuid(), p.id, 'billing.lead_guarantee', '{}'::jsonb, now(), $2, $3
            FROM organizations.memberships m
            JOIN people.people p ON p.organization_id = m.organization_id AND p.membership_id = m.id
            WHERE m.organization_id = $1 AND m.role = 'owner' AND m.status = 'active'
            """,
            row.OrganizationId,
            "חודש חינם: התחייבות הפניות שלנו",
            "בחודש שעבר לא הגיעה אליך אף פנייה בתחום ובעיר שלך, ולכן החודש הבא עלינו. לא תחויב בחידוש הקרוב."))
        {
            await notice.ExecuteNonQueryAsync(cancellationToken);
        }

        return true;
    }

    private async Task<string> RenewAsync(UnitOfWork unitOfWork, SubscriptionRow row, DateTimeOffset now, BillingActor actor, CancellationToken cancellationToken)
    {
        Guid? creditId = null;
        await using (var credit = unitOfWork.Command(
            "SELECT id FROM billing.credits WHERE organization_id = $1 AND applied_at IS NULL ORDER BY created_at LIMIT 1 FOR UPDATE",
            row.OrganizationId))
        {
            creditId = await credit.ExecuteScalarAsync(cancellationToken) as Guid?;
        }

        if (creditId is { } id)
        {
            var invoiceId = await RenewalOutcomes.PaidAsync(unitOfWork, row, row.AccountProvider, 0, null, null, null, now, actor, cancellationToken, "credit", "credited");
            await using var apply = unitOfWork.Command(
                "UPDATE billing.credits SET applied_at = now(), applied_invoice_id = $3 WHERE organization_id = $1 AND id = $2",
                row.OrganizationId, id, invoiceId);
            await apply.ExecuteNonQueryAsync(cancellationToken);
            return "credited";
        }

        return await ChargeAsync(unitOfWork, row, now, actor, cancellationToken);
    }

    private async Task<string> ChargeAsync(UnitOfWork unitOfWork, SubscriptionRow row, DateTimeOffset now, BillingActor actor, CancellationToken cancellationToken)
    {
        var price = row.PendingPlanVersionId is { } pending ? (await SubscriptionLedger.PlanAsync(unitOfWork, pending, cancellationToken)).PriceMinor : row.PriceMinor;
        if (price == 0)
        {
            await RenewalOutcomes.PaidAsync(unitOfWork, row, row.AccountProvider, 0, null, null, null, now, actor, cancellationToken);
            return "renewed";
        }

        var provider = providers.Find(row.AccountProvider);
        if (provider is null || row.PaymentMethodRef is null)
        {
            // Manual payments: the business is past_due until an operator records the payment.
            await RenewalOutcomes.FailedAsync(unitOfWork, row, row.AccountProvider, price, "no_payment_method", now, actor, cancellationToken);
            return "failed";
        }

        var charge = await provider.ChargeAsync(
            new ChargeRequest(row.OrganizationId, row.PaymentMethodRef, price, "ILS", $"renewal:{row.Id}:{row.CurrentPeriodEnd:yyyyMMdd}:{row.RetryCount}", "ProMarket subscription"),
            cancellationToken);
        if (charge.Succeeded)
        {
            await RenewalOutcomes.PaidAsync(unitOfWork, row, provider.Key, price, charge.PaymentRef, charge.DocumentNumber, charge.DocumentUrl, now, actor, cancellationToken);
            return "renewed";
        }

        await RenewalOutcomes.FailedAsync(unitOfWork, row, provider.Key, price, charge.FailureCode ?? "payment_failed", now, actor, cancellationToken);
        return "failed";
    }
}

/// <summary>What a paid or failed renewal does to a subscription, from the daily job, a provider webhook or an operator.</summary>
public static class RenewalOutcomes
{
    /// <summary>
    /// The next month is paid (or credited): a scheduled downgrade takes effect, the period moves on from the end of the
    /// last one (from now when the subscription was restricted or canceled), and the history gets a line.
    /// </summary>
    public static async Task<Guid> PaidAsync(
        UnitOfWork unitOfWork,
        SubscriptionRow before,
        string provider,
        long amountMinor,
        string? paymentRef,
        string? documentNumber,
        string? documentUrl,
        DateTimeOffset now,
        BillingActor actor,
        CancellationToken cancellationToken,
        string kind = "subscription",
        string status = "paid")
    {
        var plan = await SubscriptionLedger.PlanAsync(unitOfWork, before.PendingPlanVersionId ?? before.PlanVersionId, cancellationToken);
        var start = before.State is SubscriptionStates.Active or SubscriptionStates.PastDue && before.CurrentPeriodEnd is { } end ? end : now;
        var after = before with
        {
            PlanVersionId = plan.VersionId,
            PlanKey = plan.Key,
            PriceMinor = plan.PriceMinor,
            PendingPlanVersionId = null,
            State = SubscriptionStates.Active,
            CurrentPeriodStart = start,
            CurrentPeriodEnd = start.AddMonths(1),
            GraceEndsAt = null,
            RetryCount = 0,
            NextRetryAt = null,
            RestrictedAt = null
        };
        await SubscriptionLedger.SaveAsync(unitOfWork, before, after, status == "credited" ? "renewed_with_credit" : "renewed", actor, new { amountMinor, plan = plan.Key }, cancellationToken);
        return await SubscriptionLedger.InvoiceAsync(
            unitOfWork, after, plan.VersionId, kind, status, amountMinor, after.CurrentPeriodStart, after.CurrentPeriodEnd, provider, paymentRef, documentNumber, documentUrl, null, cancellationToken);
    }

    /// <summary>
    /// A failed renewal: `active` becomes `past_due` with 7 days of grace (R-2; still listed), retried every two days
    /// up to three times; the daily job restricts it when the grace ends.
    /// </summary>
    public static async Task FailedAsync(UnitOfWork unitOfWork, SubscriptionRow before, string provider, long amountMinor, string failureCode, DateTimeOffset now, BillingActor actor, CancellationToken cancellationToken)
    {
        var first = before.State != SubscriptionStates.PastDue;
        var grace = first ? now + SubscriptionRules.Grace : before.GraceEndsAt ?? now + SubscriptionRules.Grace;
        var retries = first ? 0 : before.RetryCount + 1;
        var next = now + SubscriptionRules.RetryEvery;
        var after = before with
        {
            State = SubscriptionStates.PastDue,
            GraceEndsAt = grace,
            RetryCount = retries,
            NextRetryAt = retries < SubscriptionRules.MaxRetries && next < grace ? next : null
        };
        await SubscriptionLedger.SaveAsync(unitOfWork, before, after, first ? "payment_failed" : "retry_failed", actor, new { failureCode }, cancellationToken);
        await SubscriptionLedger.InvoiceAsync(
            unitOfWork, after, before.PendingPlanVersionId ?? before.PlanVersionId, "subscription", "failed", amountMinor, before.CurrentPeriodEnd, before.CurrentPeriodEnd?.AddMonths(1), provider, null, null, null, failureCode, cancellationToken);
    }
}
