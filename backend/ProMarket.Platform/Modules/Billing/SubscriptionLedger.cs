using System.Text.Json;
using Npgsql;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Billing.Domain;
using ProMarket.Platform.Modules.Marketplace.Application;

namespace ProMarket.Platform.Modules.Billing;

/// <summary>One subscription with its plan and the account's saved payment method, as the ledger reads it.</summary>
public sealed record SubscriptionRow(
    Guid OrganizationId,
    Guid Id,
    Guid PlanVersionId,
    string PlanKey,
    long PriceMinor,
    string State,
    DateTimeOffset? TrialEndsAt,
    DateTimeOffset? CurrentPeriodStart,
    DateTimeOffset? CurrentPeriodEnd,
    DateTimeOffset? GraceEndsAt,
    bool CancelAtPeriodEnd,
    Guid? PendingPlanVersionId,
    int RetryCount,
    DateTimeOffset? NextRetryAt,
    DateTimeOffset? RestrictedAt,
    DateTimeOffset? CanceledAt,
    string AccountProvider,
    string? PaymentMethodRef)
{
    public DueFacts Due => new(State, TrialEndsAt, CurrentPeriodEnd, GraceEndsAt, NextRetryAt, RetryCount, RestrictedAt, CancelAtPeriodEnd);
}

public sealed record PlanRow(Guid VersionId, string Key, string DisplayName, long PriceMinor, string Currency, bool IsPublic);

/// <summary>Who caused a change: `user`, `operator` or `system` (subscription events and audit).</summary>
public sealed record BillingActor(string Type, Guid? Id, string CorrelationId)
{
    public static BillingActor System(string correlationId) => new("system", null, correlationId);
}

/// <summary>
/// Every write to a subscription goes through here, as the platform role, inside the caller's transaction: the row,
/// its append-only history (`billing.subscription_events`), an audit entry, and rule R-1 on the business when the state
/// or the plan changed (docs/53 section 3). Callers check permissions first.
/// </summary>
public static class SubscriptionLedger
{
    private const string RowSql =
        """
        SELECT s.organization_id, s.id, s.plan_version_id, p.key, v.price_minor, s.state, s.trial_ends_at, s.current_period_start,
               s.current_period_end, s.grace_ends_at, s.cancel_at_period_end, s.pending_plan_version_id, s.retry_count,
               s.next_retry_at, s.restricted_at, s.canceled_at, a.provider, a.payment_method_ref
        FROM billing.subscriptions s
        JOIN billing.plan_versions v ON v.id = s.plan_version_id
        JOIN billing.plans p ON p.id = v.plan_id
        JOIN billing.billing_accounts a ON a.organization_id = s.organization_id
        """;

    /// <summary>The organization's live subscription, locked for the rest of the transaction; null when there is none.</summary>
    public static async Task<SubscriptionRow?> LockLiveAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(RowSql + " WHERE s.organization_id = $1 AND s.state <> 'canceled' FOR UPDATE OF s", organizationId);
        return await ReadOneAsync(command, cancellationToken);
    }

    /// <summary>The live subscription, or the most recent one when every subscription is canceled.</summary>
    public static async Task<SubscriptionRow?> LatestAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            RowSql + " WHERE s.organization_id = $1 ORDER BY (s.state <> 'canceled') DESC, s.created_at DESC LIMIT 1",
            organizationId);
        return await ReadOneAsync(command, cancellationToken);
    }

    public static async Task<PlanRow> PlanAsync(UnitOfWork unitOfWork, Guid planVersionId, CancellationToken cancellationToken) =>
        await FindPlanAsync(unitOfWork, "v.id = $1", planVersionId, cancellationToken)
        ?? throw new DomainRuleViolationException(ViolationKind.NotFound, "plan.not_found", "No such plan.");

    /// <summary>The newest public version of a plan sold to owners.</summary>
    public static async Task<PlanRow> SoldPlanAsync(UnitOfWork unitOfWork, string planKey, CancellationToken cancellationToken)
    {
        if (!Plans.Sold.Contains(planKey))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "plan.not_found", "Choose one of the plans.", "planKey");
        }

        return await FindPlanAsync(unitOfWork, "p.key = $1 AND v.is_public", planKey, cancellationToken)
            ?? throw new DomainRuleViolationException(ViolationKind.Validation, "plan.not_found", "Choose one of the plans.", "planKey");
    }

    /// <summary>
    /// Saves <paramref name="after"/> over <paramref name="before"/> (or inserts it when <paramref name="before"/> is
    /// null), with one history row and one audit entry named <paramref name="cause"/>, and recomputes R-1.
    /// </summary>
    public static async Task SaveAsync(
        UnitOfWork unitOfWork,
        SubscriptionRow? before,
        SubscriptionRow after,
        string cause,
        BillingActor actor,
        object? data,
        CancellationToken cancellationToken)
    {
        if (before is null)
        {
            await using var insert = unitOfWork.Command(
                """
                INSERT INTO billing.subscriptions (organization_id, id, plan_version_id, state, trial_ends_at, current_period_start, current_period_end,
                    grace_ends_at, cancel_at_period_end, pending_plan_version_id, retry_count, next_retry_at, restricted_at, canceled_at, created_at, updated_at)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, now(), now())
                """,
                Parameters(after));
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }
        else
        {
            await using var update = unitOfWork.Command(
                """
                UPDATE billing.subscriptions
                SET plan_version_id = $3, state = $4, trial_ends_at = $5, current_period_start = $6, current_period_end = $7, grace_ends_at = $8,
                    cancel_at_period_end = $9, pending_plan_version_id = $10, retry_count = $11, next_retry_at = $12, restricted_at = $13,
                    canceled_at = $14, updated_at = now(), version = version + 1
                WHERE organization_id = $1 AND id = $2
                """,
                Parameters(after));
            await update.ExecuteNonQueryAsync(cancellationToken);
        }

        var json = JsonSerializer.Serialize(data ?? new { }, JsonSerializerOptions.Web);
        await using (var history = unitOfWork.Command(
            """
            INSERT INTO billing.subscription_events (organization_id, id, subscription_id, from_state, to_state, cause, actor_type, actor_id, occurred_at, data)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now(), $9::jsonb)
            """,
            after.OrganizationId,
            Guid.CreateVersion7(),
            after.Id,
            before?.State,
            after.State,
            cause,
            actor.Type,
            actor.Id,
            json))
        {
            await history.ExecuteNonQueryAsync(cancellationToken);
        }

        await AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(after.OrganizationId, actor.Type, actor.Id, $"subscription.{cause}", "subscription", after.Id, actor.CorrelationId, new
            {
                from = before?.State,
                to = after.State,
                plan = after.PlanKey,
                fromPlan = before?.PlanKey,
            }),
            cancellationToken);

        if (before is null || before.State != after.State || before.PlanVersionId != after.PlanVersionId)
        {
            await MarketplaceService.StoreListingAsync(unitOfWork, after.OrganizationId, actor.Type, actor.Id, actor.CorrelationId, DateTimeOffset.UtcNow, cancellationToken);
        }
    }

    /// <summary>One line of the payment history (docs/53 section 5: the tax document itself is the provider's).</summary>
    public static async Task<Guid> InvoiceAsync(
        UnitOfWork unitOfWork,
        SubscriptionRow subscription,
        Guid planVersionId,
        string kind,
        string status,
        long amountMinor,
        DateTimeOffset? periodStart,
        DateTimeOffset? periodEnd,
        string provider,
        string? paymentRef,
        string? documentNumber,
        string? documentUrl,
        string? failureCode,
        CancellationToken cancellationToken)
    {
        var id = Guid.CreateVersion7();
        await using var insert = unitOfWork.Command(
            """
            INSERT INTO billing.invoices (organization_id, id, subscription_id, plan_version_id, kind, status, amount_minor, period_start, period_end,
                provider, provider_payment_ref, document_number, document_url, failure_code, created_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, now())
            """,
            subscription.OrganizationId,
            id,
            subscription.Id,
            planVersionId,
            kind,
            status,
            amountMinor,
            periodStart,
            periodEnd,
            provider,
            paymentRef,
            documentNumber,
            documentUrl,
            failureCode);
        await insert.ExecuteNonQueryAsync(cancellationToken);

        // The first paid month of a referred business gives its referrer a free month (docs/53 section 8, GROW-2).
        if (status == "paid" && amountMinor > 0 && kind is "subscription" or "manual")
        {
            await ReferralService.OnFirstPaymentAsync(unitOfWork, subscription.OrganizationId, $"invoice:{id}", cancellationToken);
        }

        return id;
    }

    /// <summary>Saves the provider's references for the account (never card data: the last four digits only).</summary>
    public static async Task SavePaymentMethodAsync(UnitOfWork unitOfWork, Guid organizationId, string provider, string? customerRef, string? paymentMethodRef, string? cardLast4, CancellationToken cancellationToken)
    {
        await using var update = unitOfWork.Command(
            """
            UPDATE billing.billing_accounts
            SET provider = $2, provider_customer_ref = coalesce($3, provider_customer_ref), payment_method_ref = $4, card_last4 = $5,
                updated_at = now(), version = version + 1
            WHERE organization_id = $1
            """,
            organizationId,
            provider,
            customerRef,
            paymentMethodRef,
            cardLast4 is { Length: 4 } && cardLast4.All(char.IsAsciiDigit) ? cardLast4 : null);
        await update.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <summary>The business's service areas and how many other businesses there hold (or will move to) the founders plan.</summary>
    public static async Task<(int Areas, int FullestCount)> FoundersSeatsAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            """
            WITH mine AS (
                SELECT DISTINCT c.area_slug FROM marketplace.business_cities bc JOIN marketplace.cities c ON c.id = bc.city_id WHERE bc.organization_id = $1
            ), holders AS (
                SELECT DISTINCT c.area_slug, s.organization_id
                FROM billing.subscriptions s
                JOIN billing.plan_versions v ON v.id = s.plan_version_id OR v.id = s.pending_plan_version_id
                JOIN billing.plans p ON p.id = v.plan_id AND p.key = 'founders'
                JOIN marketplace.business_cities bc ON bc.organization_id = s.organization_id
                JOIN marketplace.cities c ON c.id = bc.city_id
                WHERE s.state <> 'canceled' AND s.organization_id <> $1
            )
            SELECT (SELECT count(*) FROM mine)::int,
                   coalesce((SELECT max(n) FROM (SELECT count(*) AS n FROM holders h WHERE h.area_slug IN (SELECT area_slug FROM mine) GROUP BY h.area_slug) x), 0)::int
            """,
            organizationId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        await reader.ReadAsync(cancellationToken);
        return (reader.GetInt32(0), reader.GetInt32(1));
    }

    /// <summary>Refuses the founders plan when the business has no area yet or one of its areas is full.</summary>
    public static async Task CheckFoundersSeatAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken)
    {
        // Two businesses racing for the last seat count one after the other.
        await using (var serialize = unitOfWork.Command("SELECT pg_advisory_xact_lock(hashtextextended('billing:founders', 0))"))
        {
            await serialize.ExecuteNonQueryAsync(cancellationToken);
        }

        var (areas, fullest) = await FoundersSeatsAsync(unitOfWork, organizationId, cancellationToken);
        if (areas == 0)
        {
            throw new DomainRuleViolationException(ViolationKind.Conflict, "billing.founders_needs_area", "Choose your service cities first: the founders price is counted per area.");
        }

        if (fullest >= Plans.FoundersPerArea)
        {
            throw new DomainRuleViolationException(ViolationKind.Conflict, "billing.founders_full", "The founders price is taken in your area.");
        }
    }

    private static object?[] Parameters(SubscriptionRow s) =>
    [
        s.OrganizationId, s.Id, s.PlanVersionId, s.State, s.TrialEndsAt, s.CurrentPeriodStart, s.CurrentPeriodEnd, s.GraceEndsAt,
        s.CancelAtPeriodEnd, s.PendingPlanVersionId, (short)s.RetryCount, s.NextRetryAt, s.RestrictedAt, s.CanceledAt
    ];

    private static async Task<PlanRow?> FindPlanAsync(UnitOfWork unitOfWork, string where, object value, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            $"SELECT v.id, p.key, p.display_name, v.price_minor, v.currency, v.is_public FROM billing.plan_versions v JOIN billing.plans p ON p.id = v.plan_id WHERE {where} ORDER BY v.version DESC LIMIT 1",
            value);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
        {
            return null;
        }

        return new PlanRow(reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.GetInt64(3), reader.GetString(4).Trim(), reader.GetBoolean(5));
    }

    private static async Task<SubscriptionRow?> ReadOneAsync(NpgsqlCommand command, CancellationToken cancellationToken)
    {
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
        {
            return null;
        }

        DateTimeOffset? At(int i) => reader.IsDBNull(i) ? null : reader.GetFieldValue<DateTimeOffset>(i);
        return new SubscriptionRow(
            reader.GetGuid(0),
            reader.GetGuid(1),
            reader.GetGuid(2),
            reader.GetString(3),
            reader.GetInt64(4),
            reader.GetString(5),
            At(6),
            At(7),
            At(8),
            At(9),
            reader.GetBoolean(10),
            reader.IsDBNull(11) ? null : reader.GetGuid(11),
            reader.GetInt16(12),
            At(13),
            At(14),
            At(15),
            reader.GetString(16),
            reader.IsDBNull(17) ? null : reader.GetString(17));
    }
}
