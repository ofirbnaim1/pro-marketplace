using System.Text.Json;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Billing.Domain;
using ProMarket.Platform.Modules.Billing.Providers;

namespace ProMarket.Platform.Modules.Billing;

public sealed record PlanVersionView(Guid Id, string PlanKey, string DisplayName, long PriceMinor, string Currency, string Interval, IReadOnlyDictionary<string, JsonElement> Entitlements);

public sealed record BillingOverviewView(
    PlanVersionView Plan,
    string State,
    string Provider,
    DateTimeOffset? TrialEndsAt,
    DateTimeOffset? CurrentPeriodEnd,
    DateTimeOffset? GraceEndsAt,
    string? BillingEmail,
    string? LegalName,
    string? BusinessId,
    string? CardLast4,
    IReadOnlyDictionary<string, JsonElement> Entitlements,
    long Version,
    DateTimeOffset? CurrentPeriodStart = null,
    bool CancelAtPeriodEnd = false,
    PlanVersionView? PendingPlan = null,
    DateTimeOffset? NextChargeAt = null,
    long? NextChargeMinor = null,
    int CreditMonths = 0,
    bool OnlinePayments = false);

public sealed record BillingAccountChanges(string? BillingEmail, string? LegalName, string? BusinessId);

/// <summary>A plan as the owner may choose it now: <see cref="Change"/> says what choosing it does.</summary>
public sealed record PlanChoiceView(PlanVersionView Plan, bool Current, bool Available, string? UnavailableReason, string Change);

/// <summary>The result of choosing a plan: `checkout` (go to <see cref="CheckoutUrl"/>), `upgraded`, `scheduled` or `unchanged`.</summary>
public sealed record PlanChangeView(string Outcome, Guid? CheckoutId, string? CheckoutUrl, BillingOverviewView Billing);

public sealed record InvoiceView(
    Guid Id,
    long Number,
    string Kind,
    string Status,
    long AmountMinor,
    string Currency,
    string PlanName,
    DateTimeOffset? PeriodStart,
    DateTimeOffset? PeriodEnd,
    string? DocumentNumber,
    string? DocumentUrl,
    string? FailureCode,
    DateTimeOffset CreatedAt);

public sealed record CheckoutView(Guid Id, string Status, string PlanKey, string PlanName, long AmountMinor, string Currency, DateTimeOffset CreatedAt, DateTimeOffset? CompletedAt);

/// <summary>
/// The business's ProMarket subscription (docs/53, task M-9, on the docs/28 base): plans, trial, choosing a plan through
/// the payment provider's hosted page, upgrades now and downgrades at the end of the paid month, cancelling at the
/// end of the period, the payment history, and the billing details owners keep. Reads run as the app role under
/// row-level security; subscription writes run as the platform role after the permission check
/// (<see cref="SubscriptionLedger"/>).
/// </summary>
public interface IBillingService
{
    Task<BillingOverviewView> GetAsync(TenantContext tenant, CancellationToken cancellationToken);

    Task<BillingOverviewView> UpdateAccountAsync(TenantContext tenant, BillingAccountChanges changes, long? expectedVersion, CancellationToken cancellationToken);

    Task<IReadOnlyList<PlanVersionView>> ListPublicPlansAsync(CancellationToken cancellationToken);

    Task<IReadOnlyList<PlanChoiceView>> ListPlanChoicesAsync(TenantContext tenant, CancellationToken cancellationToken);

    Task<PlanChangeView> ChangePlanAsync(TenantContext tenant, string planKey, CancellationToken cancellationToken);

    Task<BillingOverviewView> CancelAsync(TenantContext tenant, CancellationToken cancellationToken);

    Task<BillingOverviewView> ResumeAsync(TenantContext tenant, CancellationToken cancellationToken);

    Task<IReadOnlyList<InvoiceView>> ListInvoicesAsync(TenantContext tenant, CancellationToken cancellationToken);

    Task<CheckoutView> GetCheckoutAsync(TenantContext tenant, Guid checkoutId, CancellationToken cancellationToken);
}

public sealed class BillingService(IDataSourceProvider dataSources, PaymentProviders? providers = null, TimeProvider? clock = null) : IBillingService
{
    private readonly PaymentProviders payments = providers ?? new PaymentProviders([], "manual");
    private readonly TimeProvider time = clock ?? TimeProvider.System;

    public async Task<BillingOverviewView> GetAsync(TenantContext tenant, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        return await OverviewAsync(unitOfWork, tenant.OrganizationId, payments.Active is not null, cancellationToken);
    }

    public async Task<IReadOnlyList<PlanChoiceView>> ListPlanChoicesAsync(TenantContext tenant, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await PlatformAsync(cancellationToken);
        var current = await SubscriptionLedger.LatestAsync(unitOfWork, tenant.OrganizationId, cancellationToken);
        var (areas, fullest) = await SubscriptionLedger.FoundersSeatsAsync(unitOfWork, tenant.OrganizationId, cancellationToken);
        var choices = new List<PlanChoiceView>();
        foreach (var key in Plans.Sold)
        {
            var plan = await SubscriptionLedger.SoldPlanAsync(unitOfWork, key, cancellationToken);
            var view = await PlanAsync(unitOfWork, plan.VersionId, cancellationToken);
            var kind = current is null || current.State == SubscriptionStates.Canceled
                ? PlanChangeKind.Checkout
                : SubscriptionRules.Classify(current.State, current.PaymentMethodRef is not null, current.PlanKey, current.PriceMinor, key, plan.PriceMinor);
            var isCurrent = kind == PlanChangeKind.Same;
            string? reason = null;
            if (key == Plans.Founders && current?.PlanKey != Plans.Founders && current?.PendingPlanVersionId != plan.VersionId)
            {
                if (areas == 0)
                {
                    reason = "billing.founders_needs_area";
                }
                else if (fullest >= Plans.FoundersPerArea)
                {
                    reason = "billing.founders_full";
                }
            }

            reason ??= payments.Active is null && kind is PlanChangeKind.Checkout or PlanChangeKind.Upgrade ? "billing.provider_unavailable" : null;
            var change = kind switch
            {
                PlanChangeKind.Same => "current",
                PlanChangeKind.Upgrade => "upgrade",
                PlanChangeKind.Downgrade => current?.PendingPlanVersionId == plan.VersionId ? "scheduled" : "downgrade",
                _ => "checkout"
            };
            choices.Add(new PlanChoiceView(view, isCurrent, reason is null && !isCurrent, reason, change));
        }

        return choices;
    }

    public async Task<PlanChangeView> ChangePlanAsync(TenantContext tenant, string planKey, CancellationToken cancellationToken)
    {
        RequireManager(tenant);
        var actor = new BillingActor("user", tenant.UserAccountId, tenant.CorrelationId);
        var now = time.GetUtcNow();
        Guid? checkoutId = null;
        string? checkoutUrl = null;
        string outcome;
        await using (var unitOfWork = await PlatformAsync(cancellationToken))
        {
            var plan = await SubscriptionLedger.SoldPlanAsync(unitOfWork, planKey, cancellationToken);
            var current = await SubscriptionLedger.LockLiveAsync(unitOfWork, tenant.OrganizationId, cancellationToken);
            var kind = current is null
                ? PlanChangeKind.Checkout
                : SubscriptionRules.Classify(current.State, current.PaymentMethodRef is not null, current.PlanKey, current.PriceMinor, plan.Key, plan.PriceMinor);

            if (plan.Key == Plans.Founders && current?.PlanKey != Plans.Founders && kind != PlanChangeKind.Same)
            {
                await SubscriptionLedger.CheckFoundersSeatAsync(unitOfWork, tenant.OrganizationId, cancellationToken);
            }

            switch (kind)
            {
                case PlanChangeKind.Same:
                    outcome = "unchanged";
                    if (current!.PendingPlanVersionId is not null || current.CancelAtPeriodEnd)
                    {
                        // Choosing the current plan again withdraws a scheduled downgrade or cancellation.
                        await SubscriptionLedger.SaveAsync(unitOfWork, current, current with { PendingPlanVersionId = null, CancelAtPeriodEnd = false }, "change_withdrawn", actor, null, cancellationToken);
                    }

                    break;

                case PlanChangeKind.Downgrade:
                    outcome = "scheduled";
                    await SubscriptionLedger.SaveAsync(
                        unitOfWork, current!, current! with { PendingPlanVersionId = plan.VersionId, CancelAtPeriodEnd = false }, "downgrade_scheduled", actor, new { plan = plan.Key }, cancellationToken);
                    break;

                case PlanChangeKind.Upgrade:
                    outcome = "upgraded";
                    await UpgradeAsync(unitOfWork, current!, plan, actor, now, cancellationToken);
                    break;

                default:
                    outcome = "checkout";
                    (checkoutId, checkoutUrl) = await StartCheckoutAsync(unitOfWork, tenant, plan, now, cancellationToken);
                    break;
            }

            await unitOfWork.CommitAsync(cancellationToken);
        }

        return new PlanChangeView(outcome, checkoutId, checkoutUrl, await GetAsync(tenant, cancellationToken));
    }

    public async Task<BillingOverviewView> CancelAsync(TenantContext tenant, CancellationToken cancellationToken)
    {
        RequireManager(tenant);
        var actor = new BillingActor("user", tenant.UserAccountId, tenant.CorrelationId);
        await using (var unitOfWork = await PlatformAsync(cancellationToken))
        {
            var current = await SubscriptionLedger.LockLiveAsync(unitOfWork, tenant.OrganizationId, cancellationToken)
                ?? throw new DomainRuleViolationException(ViolationKind.Conflict, "billing.not_active", "There is no subscription to cancel.");
            if (current.State == SubscriptionStates.Restricted)
            {
                // Nothing is paid for: the subscription ends now (docs/28 section 4).
                await SubscriptionLedger.SaveAsync(
                    unitOfWork, current, current with { State = SubscriptionStates.Canceled, CanceledAt = time.GetUtcNow(), PendingPlanVersionId = null }, "canceled", actor, null, cancellationToken);
            }
            else if (!current.CancelAtPeriodEnd)
            {
                // The page stays listed until the end of the paid month (or the trial), then leaves the directory.
                await SubscriptionLedger.SaveAsync(unitOfWork, current, current with { CancelAtPeriodEnd = true, PendingPlanVersionId = null }, "cancel_scheduled", actor, null, cancellationToken);
            }

            if (payments.Find(current.AccountProvider) is { } provider)
            {
                await provider.CancelAsync(null, cancellationToken);
            }

            await unitOfWork.CommitAsync(cancellationToken);
        }

        return await GetAsync(tenant, cancellationToken);
    }

    public async Task<BillingOverviewView> ResumeAsync(TenantContext tenant, CancellationToken cancellationToken)
    {
        RequireManager(tenant);
        var actor = new BillingActor("user", tenant.UserAccountId, tenant.CorrelationId);
        await using (var unitOfWork = await PlatformAsync(cancellationToken))
        {
            var current = await SubscriptionLedger.LockLiveAsync(unitOfWork, tenant.OrganizationId, cancellationToken);
            if (current is null)
            {
                throw new DomainRuleViolationException(ViolationKind.Conflict, "billing.not_active", "The subscription has ended. Choose a plan to start again.");
            }

            if (current.CancelAtPeriodEnd)
            {
                await SubscriptionLedger.SaveAsync(unitOfWork, current, current with { CancelAtPeriodEnd = false }, "cancel_withdrawn", actor, null, cancellationToken);
            }

            await unitOfWork.CommitAsync(cancellationToken);
        }

        return await GetAsync(tenant, cancellationToken);
    }

    public async Task<IReadOnlyList<InvoiceView>> ListInvoicesAsync(TenantContext tenant, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        await using var command = unitOfWork.Command(
            """
            SELECT i.id, i.number, i.kind, i.status, i.amount_minor, i.currency, p.display_name, i.period_start, i.period_end,
                   i.document_number, i.document_url, i.failure_code, i.created_at
            FROM billing.invoices i
            JOIN billing.plan_versions v ON v.id = i.plan_version_id
            JOIN billing.plans p ON p.id = v.plan_id
            WHERE i.organization_id = $1
            ORDER BY i.created_at DESC, i.number DESC
            LIMIT 100
            """,
            tenant.OrganizationId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var items = new List<InvoiceView>();
        while (await reader.ReadAsync(cancellationToken))
        {
            DateTimeOffset? At(int i) => reader.IsDBNull(i) ? null : reader.GetFieldValue<DateTimeOffset>(i);
            string? Text(int i) => reader.IsDBNull(i) ? null : reader.GetString(i);
            items.Add(new InvoiceView(
                reader.GetGuid(0), reader.GetInt64(1), reader.GetString(2), reader.GetString(3), reader.GetInt64(4), reader.GetString(5).Trim(),
                reader.GetString(6), At(7), At(8), Text(9), Text(10), Text(11), reader.GetFieldValue<DateTimeOffset>(12)));
        }

        return items;
    }

    public async Task<CheckoutView> GetCheckoutAsync(TenantContext tenant, Guid checkoutId, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        await using var command = unitOfWork.Command(
            """
            SELECT c.id, CASE WHEN c.status = 'pending' AND c.expires_at <= now() THEN 'expired' ELSE c.status END, p.key, p.display_name,
                   c.amount_minor, c.currency, c.created_at, c.completed_at
            FROM billing.checkout_sessions c
            JOIN billing.plan_versions v ON v.id = c.plan_version_id
            JOIN billing.plans p ON p.id = v.plan_id
            WHERE c.organization_id = $1 AND c.id = $2
            """,
            tenant.OrganizationId,
            checkoutId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
        {
            throw new DomainRuleViolationException(ViolationKind.NotFound, "checkout.not_found", "No such payment.");
        }

        return new CheckoutView(
            reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.GetInt64(4), reader.GetString(5).Trim(),
            reader.GetFieldValue<DateTimeOffset>(6), reader.IsDBNull(7) ? null : reader.GetFieldValue<DateTimeOffset>(7));
    }

    /// <summary>
    /// A new business's billing account and its 30-day trial (docs/51 journey 2.2 step 4), inside its creation
    /// transaction. The trial has everything in Pro; at its end the owner pays on the provider's page.
    /// </summary>
    public static async Task OpenForNewStudioAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken)
    {
        var subscriptionId = Guid.CreateVersion7();
        await using (var account = unitOfWork.Command("INSERT INTO billing.billing_accounts (organization_id, created_at, updated_at) VALUES ($1, now(), now())", organizationId))
        {
            await account.ExecuteNonQueryAsync(cancellationToken);
        }

        await using (var subscription = unitOfWork.Command(
            """
            INSERT INTO billing.subscriptions (organization_id, id, plan_version_id, state, trial_ends_at, current_period_start, current_period_end, created_at, updated_at)
            VALUES ($1, $2, $3, 'trialing', now() + $4::interval, now(), now() + $4::interval, now(), now())
            """,
            organizationId, subscriptionId, Plans.TrialVersionId, Plans.TrialLength))
        {
            await subscription.ExecuteNonQueryAsync(cancellationToken);
        }

        await using var history = unitOfWork.Command(
            "INSERT INTO billing.subscription_events (organization_id, id, subscription_id, from_state, to_state, cause, actor_type, occurred_at) VALUES ($1, $2, $3, NULL, 'trialing', 'business_created', 'system', now())",
            organizationId, Guid.CreateVersion7(), subscriptionId);
        await history.ExecuteNonQueryAsync(cancellationToken);
    }

    private async Task UpgradeAsync(UnitOfWork unitOfWork, SubscriptionRow current, PlanRow plan, BillingActor actor, DateTimeOffset now, CancellationToken cancellationToken)
    {
        var provider = payments.Find(current.AccountProvider)
            ?? throw new DomainRuleViolationException(ViolationKind.ServiceUnavailable, "billing.provider_unavailable", "Online payment is not available yet.");
        var amount = SubscriptionRules.Proration(current.PriceMinor, plan.PriceMinor, current.CurrentPeriodStart ?? now, current.CurrentPeriodEnd ?? now, now);
        ChargeResult? charge = null;
        if (amount > 0)
        {
            charge = await provider.ChargeAsync(
                new ChargeRequest(current.OrganizationId, current.PaymentMethodRef!, amount, "ILS", $"upgrade:{current.Id}:{plan.VersionId}:{now:yyyyMMddHHmm}", $"Upgrade to {plan.Key}"),
                cancellationToken);
            await SubscriptionLedger.InvoiceAsync(
                unitOfWork, current, plan.VersionId, "proration", charge.Succeeded ? "paid" : "failed", amount, now, current.CurrentPeriodEnd, provider.Key,
                charge.PaymentRef, charge.DocumentNumber, charge.DocumentUrl, charge.FailureCode, cancellationToken);
            if (!charge.Succeeded)
            {
                // The failed attempt stays in the history; the plan does not change.
                await unitOfWork.CommitAsync(cancellationToken);
                throw new DomainRuleViolationException(ViolationKind.Conflict, "billing.payment_failed", "The card was declined. Update the payment method and try again.");
            }
        }

        await SubscriptionLedger.SaveAsync(
            unitOfWork,
            current,
            current with { PlanVersionId = plan.VersionId, PlanKey = plan.Key, PriceMinor = plan.PriceMinor, PendingPlanVersionId = null },
            "upgraded",
            actor,
            new { plan = plan.Key, charged = amount },
            cancellationToken);
    }

    private async Task<(Guid Id, string Url)> StartCheckoutAsync(UnitOfWork unitOfWork, TenantContext tenant, PlanRow plan, DateTimeOffset now, CancellationToken cancellationToken)
    {
        var provider = payments.Active
            ?? throw new DomainRuleViolationException(ViolationKind.ServiceUnavailable, "billing.provider_unavailable", "Online payment is not available yet. The ProMarket team will send you a payment link.");
        string slug;
        string name;
        await using (var read = unitOfWork.Command("SELECT slug, display_name FROM organizations.organizations WHERE id = $1", tenant.OrganizationId))
        await using (var reader = await read.ExecuteReaderAsync(cancellationToken))
        {
            await reader.ReadAsync(cancellationToken);
            slug = reader.GetString(0);
            name = reader.GetString(1);
        }

        var id = Guid.CreateVersion7();
        var page = await provider.CreateCheckoutAsync(
            new CheckoutRequest(tenant.OrganizationId, id, name, plan.Key, plan.DisplayName, plan.PriceMinor, plan.Currency, $"/o/{slug}/billing?checkout={id}"),
            cancellationToken);
        await using (var insert = unitOfWork.Command(
            """
            INSERT INTO billing.checkout_sessions (organization_id, id, plan_version_id, provider, provider_session_ref, amount_minor, currency, created_by, created_at, expires_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
            """,
            tenant.OrganizationId, id, plan.VersionId, provider.Key, page.ProviderSessionRef, plan.PriceMinor, plan.Currency, tenant.UserAccountId, now, now.AddHours(1)))
        {
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }

        await AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(tenant.OrganizationId, "user", tenant.UserAccountId, "billing.checkout.started", "checkout", id, tenant.CorrelationId, new { plan = plan.Key, provider = provider.Key }),
            cancellationToken);
        return (id, page.RedirectUrl);
    }

    private static void RequireManager(TenantContext tenant)
    {
        if (!tenant.Has(Permissions.BillingManage))
        {
            throw new DomainRuleViolationException(ViolationKind.Forbidden, "permission.denied", "Only the owner changes the subscription.");
        }
    }

    private Task<UnitOfWork> PlatformAsync(CancellationToken cancellationToken) =>
        UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);

    public async Task<BillingOverviewView> UpdateAccountAsync(TenantContext tenant, BillingAccountChanges changes, long? expectedVersion, CancellationToken cancellationToken)
    {
        var email = changes.BillingEmail?.Trim();
        if (email is not null && (email.Length > 254 || !email.Contains('@', StringComparison.Ordinal)))
        {
            throw Invalid("billingEmail", "Enter a valid email address.");
        }

        var legalName = changes.LegalName?.Trim();
        if (legalName is { Length: 0 or > 120 })
        {
            throw Invalid("legalName", "Use 1 to 120 characters.");
        }

        if (changes.BusinessId is not null && !System.Text.RegularExpressions.Regex.IsMatch(changes.BusinessId, "^[0-9]{9}$", System.Text.RegularExpressions.RegexOptions.None, TimeSpan.FromMilliseconds(100)))
        {
            throw Invalid("businessId", "Use the 9-digit company or licensed-dealer number.");
        }

        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        await using (var update = unitOfWork.Command(
            """
            UPDATE billing.billing_accounts
            SET billing_email = coalesce($2, billing_email), legal_name = coalesce($3, legal_name), business_id = coalesce($4, business_id),
                updated_at = now(), version = version + 1
            WHERE organization_id = $1 AND ($5::bigint IS NULL OR version = $5)
            """,
            tenant.OrganizationId, email, legalName, changes.BusinessId, expectedVersion))
        {
            if (await update.ExecuteNonQueryAsync(cancellationToken) == 0)
            {
                throw new DomainRuleViolationException(ViolationKind.Conflict, "concurrency.conflict", "Someone changed this in the meantime. Reload and try again.");
            }
        }

        // Audit keeps the names of the changed fields only: billing details identify a business, not a studio member.
        string[] fields = [.. new[] { ("billingEmail", email), ("legalName", legalName), ("businessId", changes.BusinessId) }.Where(f => f.Item2 is not null).Select(f => f.Item1)];
        await AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(tenant.OrganizationId, "user", tenant.UserAccountId, "billing_account.updated", "organization", tenant.OrganizationId, tenant.CorrelationId, new { fields }),
            cancellationToken);
        var updated = await OverviewAsync(unitOfWork, tenant.OrganizationId, payments.Active is not null, cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return updated;
    }

    public async Task<IReadOnlyList<PlanVersionView>> ListPublicPlansAsync(CancellationToken cancellationToken)
    {
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, null, null, cancellationToken);
        var ids = new List<Guid>();
        await using (var command = unitOfWork.Command("SELECT id FROM billing.plan_versions WHERE is_public ORDER BY price_minor"))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                ids.Add(reader.GetGuid(0));
            }
        }

        var plans = new List<PlanVersionView>();
        foreach (var id in ids)
        {
            plans.Add(await PlanAsync(unitOfWork, id, cancellationToken));
        }

        return plans;
    }

    /// <summary>
    /// Refuses creating one more of something above the studio's limit (docs/28 section 5.2), counted inside the
    /// caller's transaction. A missing key means no limit.
    /// </summary>
    public static async Task CheckLimitAsync(UnitOfWork unitOfWork, Guid organizationId, string key, string countSql, CancellationToken cancellationToken, params object?[] more)
    {
        // Two creations racing for the last seat count one after the other (review on #105).
        await using (var serialize = unitOfWork.Command("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", $"entitlement:{organizationId}:{key}"))
        {
            await serialize.ExecuteNonQueryAsync(cancellationToken);
        }

        var entitlements = await EntitlementsAsync(unitOfWork, organizationId, cancellationToken);
        if (!entitlements.TryGetValue(key, out var limit) || limit.ValueKind != JsonValueKind.Number)
        {
            return;
        }

        await using var count = unitOfWork.Command(countSql, [organizationId, .. more]);
        var used = Convert.ToInt64(await count.ExecuteScalarAsync(cancellationToken), System.Globalization.CultureInfo.InvariantCulture);
        if (used >= limit.GetInt64())
        {
            throw new DomainRuleViolationException(ViolationKind.Forbidden, "entitlement.limit_reached", $"Your plan allows {limit.GetInt64()} ({key}).")
            {
                Extensions = new Dictionary<string, object?> { ["key"] = key, ["limit"] = limit.GetInt64() }
            };
        }
    }

    /// <summary>`staff.max` counts owners, admins and staff, live or invited (docs/28 section 5.2).</summary>
    public const string StaffCountSql =
        """
        SELECT (SELECT count(*) FROM organizations.memberships WHERE organization_id = $1 AND role <> 'client' AND status IN ('active', 'suspended', 'invited'))
             + (SELECT count(*) FROM organizations.invitations WHERE organization_id = $1 AND role <> 'client' AND status = 'pending' AND expires_at > now())
        """;

    /// <summary>The live plan's entitlements with unexpired operator overrides on top.</summary>
    public static async Task<IReadOnlyDictionary<string, JsonElement>> EntitlementsAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken)
    {
        var result = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        await using (var plan = unitOfWork.Command(
            """
            SELECT e.key, e.value::text
            FROM billing.subscriptions s
            JOIN billing.plan_entitlements e ON e.plan_version_id = s.plan_version_id
            WHERE s.organization_id = $1 AND s.state <> 'canceled'
            """,
            organizationId))
        await using (var reader = await plan.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                result[reader.GetString(0)] = JsonDocument.Parse(reader.GetString(1)).RootElement.Clone();
            }
        }

        await using (var overrides = unitOfWork.Command(
            "SELECT key, value::text FROM billing.entitlement_overrides WHERE organization_id = $1 AND (ends_at IS NULL OR ends_at > now())",
            organizationId))
        await using (var reader = await overrides.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                result[reader.GetString(0)] = JsonDocument.Parse(reader.GetString(1)).RootElement.Clone();
            }
        }

        return result;
    }

    private static async Task<BillingOverviewView> OverviewAsync(UnitOfWork unitOfWork, Guid organizationId, bool onlinePayments, CancellationToken cancellationToken)
    {
        Guid planVersion;
        Guid? pendingVersion;
        string state;
        DateTimeOffset? trialEnds, periodStart, periodEnd, graceEnds, nextRetry;
        bool cancelAtPeriodEnd;
        string provider;
        string? email, legalName, businessId, card;
        long version;
        int credits;
        await using (var command = unitOfWork.Command(
            """
            SELECT s.plan_version_id, s.state, s.trial_ends_at, s.current_period_end, s.grace_ends_at,
                   a.provider, a.billing_email, a.legal_name, a.business_id, a.card_last4, a.version,
                   s.current_period_start, s.cancel_at_period_end, s.pending_plan_version_id, s.next_retry_at,
                   (SELECT count(*) FROM billing.credits c WHERE c.organization_id = s.organization_id AND c.applied_at IS NULL)::int
            FROM billing.subscriptions s
            JOIN billing.billing_accounts a ON a.organization_id = s.organization_id
            WHERE s.organization_id = $1
            ORDER BY (s.state <> 'canceled') DESC, s.created_at DESC
            LIMIT 1
            """,
            organizationId))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            if (!await reader.ReadAsync(cancellationToken))
            {
                throw new DomainRuleViolationException(ViolationKind.NotFound, "billing.not_found", "This business has no subscription.");
            }

            DateTimeOffset? At(int i) => reader.IsDBNull(i) ? null : reader.GetFieldValue<DateTimeOffset>(i);
            string? Text(int i) => reader.IsDBNull(i) ? null : reader.GetString(i);
            planVersion = reader.GetGuid(0);
            state = reader.GetString(1);
            trialEnds = At(2);
            periodEnd = At(3);
            graceEnds = At(4);
            provider = reader.GetString(5);
            email = Text(6);
            legalName = Text(7);
            businessId = Text(8);
            card = Text(9);
            version = reader.GetInt64(10);
            periodStart = At(11);
            cancelAtPeriodEnd = reader.GetBoolean(12);
            pendingVersion = reader.IsDBNull(13) ? null : reader.GetGuid(13);
            nextRetry = At(14);
            credits = reader.GetInt32(15);
        }

        var plan = await PlanAsync(unitOfWork, planVersion, cancellationToken);
        var pending = pendingVersion is { } p ? await PlanAsync(unitOfWork, p, cancellationToken) : null;
        var entitlements = await EntitlementsAsync(unitOfWork, organizationId, cancellationToken);

        // What the owner will be charged next, and when (nothing is charged automatically at the end of a trial).
        DateTimeOffset? nextAt = null;
        long? nextAmount = null;
        if (state == SubscriptionStates.Active && !cancelAtPeriodEnd)
        {
            nextAt = periodEnd;
            nextAmount = credits > 0 ? 0 : (pending ?? plan).PriceMinor;
        }
        else if (state == SubscriptionStates.PastDue && !cancelAtPeriodEnd)
        {
            nextAt = nextRetry;
            nextAmount = plan.PriceMinor;
        }

        return new BillingOverviewView(
            plan, state, provider, trialEnds, periodEnd, graceEnds, email, legalName, businessId, card, entitlements, version,
            periodStart, cancelAtPeriodEnd, pending, nextAt, nextAmount, credits, onlinePayments);
    }

    internal static async Task<PlanVersionView> PlanAsync(UnitOfWork unitOfWork, Guid planVersionId, CancellationToken cancellationToken)
    {
        string key, name, currency, interval;
        long price;
        await using (var command = unitOfWork.Command(
            "SELECT p.key, p.display_name, v.price_minor, v.currency, v.interval FROM billing.plan_versions v JOIN billing.plans p ON p.id = v.plan_id WHERE v.id = $1",
            planVersionId))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            await reader.ReadAsync(cancellationToken);
            key = reader.GetString(0);
            name = reader.GetString(1);
            price = reader.GetInt64(2);
            currency = reader.GetString(3).Trim();
            interval = reader.GetString(4);
        }

        var entitlements = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        await using (var command = unitOfWork.Command("SELECT key, value::text FROM billing.plan_entitlements WHERE plan_version_id = $1", planVersionId))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                entitlements[reader.GetString(0)] = JsonDocument.Parse(reader.GetString(1)).RootElement.Clone();
            }
        }

        return new PlanVersionView(planVersionId, key, name, price, currency, interval, entitlements);
    }

    private static DomainRuleViolationException Invalid(string field, string message) =>
        new(ViolationKind.Validation, $"{field}.invalid", message, field);

    private Task<UnitOfWork> BeginAsync(TenantContext tenant, CancellationToken cancellationToken) =>
        UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, tenant.UserAccountId, tenant.OrganizationId, cancellationToken);
}
