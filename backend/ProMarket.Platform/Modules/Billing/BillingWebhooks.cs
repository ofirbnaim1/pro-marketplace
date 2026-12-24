using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Billing.Domain;
using ProMarket.Platform.Modules.Billing.Providers;

namespace ProMarket.Platform.Modules.Billing;

/// <summary>`received` (applied now), `duplicate` (the provider sent it before) or `ignored` (nothing to apply).</summary>
public sealed record WebhookOutcome(string Result, string? Error = null);

/// <summary>The fake provider's hosted page: what is being paid for. No personal data.</summary>
public sealed record FakeCheckoutView(string BusinessName, string PlanName, long AmountMinor, string Currency, string Status);

/// <summary>
/// Provider webhooks (docs/28 section 6.2): verified by the provider's adapter, written to `billing.webhook_inbox`
/// (unique by the provider's event id, so a repeated event changes nothing), and applied to the subscription. Locally
/// and on dev there is no queue, so the event is applied in the same transaction as the inbox row; a deployed
/// provider would hand the row to the worker instead. A redirect back from the hosted page is never a payment.
/// </summary>
public interface IBillingWebhooks
{
    Task<WebhookOutcome> ReceiveAsync(string providerKey, IReadOnlyDictionary<string, string> headers, string body, CancellationToken cancellationToken);

    /// <summary>The fake hosted page (`/pay/fake/{token}`); null when the token is unknown or the fake provider is off.</summary>
    Task<FakeCheckoutView?> GetFakeCheckoutAsync(string token, CancellationToken cancellationToken);

    /// <summary>The owner's choice on the fake page, sent as the provider's signed webhook. Returns the console path to go back to.</summary>
    Task<string> CompleteFakeCheckoutAsync(string token, string outcome, bool declineRenewals, CancellationToken cancellationToken);
}

public sealed class BillingWebhooks(IDataSourceProvider dataSources, PaymentProviders providers, TimeProvider? clock = null) : IBillingWebhooks
{
    private readonly TimeProvider time = clock ?? TimeProvider.System;

    public async Task<WebhookOutcome> ReceiveAsync(string providerKey, IReadOnlyDictionary<string, string> headers, string body, CancellationToken cancellationToken)
    {
        var provider = providers.Find(providerKey)
            ?? throw new DomainRuleViolationException(ViolationKind.NotFound, "billing.provider_not_found", "No such payment provider.");
        BillingEvent billingEvent;
        try
        {
            billingEvent = provider.ParseWebhook(headers, body);
        }
        catch (WebhookRejectedException e)
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "billing.webhook_invalid", $"The event was refused ({e.Message}).");
        }

        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        var inboxId = Guid.CreateVersion7();
        await using (var insert = unitOfWork.Command(
            """
            INSERT INTO billing.webhook_inbox (id, provider, provider_event_id, event_type, received_at, payload)
            VALUES ($1, $2, $3, $4, now(), $5::jsonb)
            ON CONFLICT (provider, provider_event_id) DO NOTHING
            """,
            inboxId, provider.Key, billingEvent.ProviderEventId, billingEvent.Type, body))
        {
            if (await insert.ExecuteNonQueryAsync(cancellationToken) == 0)
            {
                return new WebhookOutcome("duplicate");
            }
        }

        var error = await ApplyAsync(unitOfWork, provider, billingEvent, time.GetUtcNow(), $"webhook:{provider.Key}:{billingEvent.ProviderEventId}", cancellationToken);
        await using (var processed = unitOfWork.Command("UPDATE billing.webhook_inbox SET processed_at = now(), error = $2 WHERE id = $1", inboxId, error))
        {
            await processed.ExecuteNonQueryAsync(cancellationToken);
        }

        await unitOfWork.CommitAsync(cancellationToken);
        return new WebhookOutcome(error is null ? "received" : "ignored", error);
    }

    public async Task<FakeCheckoutView?> GetFakeCheckoutAsync(string token, CancellationToken cancellationToken)
    {
        if (providers.Fake is null || token.Length is < 16 or > 64)
        {
            return null;
        }

        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        await using var command = unitOfWork.Command(
            """
            SELECT o.display_name, p.display_name, c.amount_minor, c.currency,
                   CASE WHEN c.status = 'pending' AND c.expires_at <= now() THEN 'expired' ELSE c.status END
            FROM billing.checkout_sessions c
            JOIN organizations.organizations o ON o.id = c.organization_id
            JOIN billing.plan_versions v ON v.id = c.plan_version_id
            JOIN billing.plans p ON p.id = v.plan_id
            WHERE c.provider = 'fake' AND c.provider_session_ref = $1
            """,
            token);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        return await reader.ReadAsync(cancellationToken)
            ? new FakeCheckoutView(reader.GetString(0), reader.GetString(1), reader.GetInt64(2), reader.GetString(3).Trim(), reader.GetString(4))
            : null;
    }

    public async Task<string> CompleteFakeCheckoutAsync(string token, string outcome, bool declineRenewals, CancellationToken cancellationToken)
    {
        if (outcome is not ("succeeded" or "failed" or "canceled"))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "outcome.invalid", "Choose succeeded, failed or canceled.", "outcome");
        }

        var fake = providers.Fake;
        var page = fake is null ? null : await GetFakeCheckoutAsync(token, cancellationToken);
        if (fake is null || page is null)
        {
            throw new DomainRuleViolationException(ViolationKind.NotFound, "checkout.not_found", "No such payment page.");
        }

        if (page.Status != "pending")
        {
            throw new DomainRuleViolationException(ViolationKind.Conflict, "checkout.closed", "This payment page is no longer open.");
        }

        var (body, signature) = fake.CheckoutOutcome(token, outcome, declineRenewals, page.AmountMinor);
        await ReceiveAsync(FakePaymentProvider.ProviderKey, new Dictionary<string, string> { [FakePaymentProvider.SignatureHeader] = signature }, body, cancellationToken);

        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        await using var command = unitOfWork.Command(
            """
            SELECT o.slug, c.id FROM billing.checkout_sessions c JOIN organizations.organizations o ON o.id = c.organization_id
            WHERE c.provider = 'fake' AND c.provider_session_ref = $1
            """,
            token);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        await reader.ReadAsync(cancellationToken);
        return $"/o/{reader.GetString(0)}/billing?checkout={reader.GetGuid(1)}";
    }

    /// <summary>Applies one verified event; returns why nothing was applied, or null.</summary>
    internal static async Task<string?> ApplyAsync(UnitOfWork unitOfWork, IPaymentProvider provider, BillingEvent e, DateTimeOffset now, string correlationId, CancellationToken cancellationToken)
    {
        var actor = BillingActor.System(correlationId);
        switch (e.Type)
        {
            case BillingEventTypes.CheckoutCompleted:
            case BillingEventTypes.CheckoutFailed:
            case BillingEventTypes.CheckoutCanceled:
                return await ApplyCheckoutAsync(unitOfWork, provider, e, now, actor, cancellationToken);

            case BillingEventTypes.PaymentSucceeded:
            case BillingEventTypes.PaymentFailed:
                if (e.OrganizationId is not { } organizationId)
                {
                    return "organization.missing";
                }

                var current = await SubscriptionLedger.LockLiveAsync(unitOfWork, organizationId, cancellationToken);
                if (current is null || current.State == SubscriptionStates.Trialing)
                {
                    return "subscription.not_billable";
                }

                if (e.Type == BillingEventTypes.PaymentSucceeded)
                {
                    await RenewalOutcomes.PaidAsync(unitOfWork, current, provider.Key, e.AmountMinor ?? current.PriceMinor, e.PaymentRef, e.DocumentNumber, e.DocumentUrl, now, actor, cancellationToken);
                }
                else
                {
                    await RenewalOutcomes.FailedAsync(unitOfWork, current, provider.Key, e.AmountMinor ?? current.PriceMinor, e.FailureCode ?? "payment_failed", now, actor, cancellationToken);
                }

                return null;

            default:
                return "type.unknown";
        }
    }

    private static async Task<string?> ApplyCheckoutAsync(UnitOfWork unitOfWork, IPaymentProvider provider, BillingEvent e, DateTimeOffset now, BillingActor actor, CancellationToken cancellationToken)
    {
        Guid organizationId, checkoutId, planVersionId;
        string status;
        long amount;
        await using (var read = unitOfWork.Command(
            "SELECT organization_id, id, plan_version_id, status, amount_minor FROM billing.checkout_sessions WHERE provider = $1 AND provider_session_ref = $2 FOR UPDATE",
            provider.Key, e.SessionRef ?? string.Empty))
        await using (var reader = await read.ExecuteReaderAsync(cancellationToken))
        {
            if (!await reader.ReadAsync(cancellationToken))
            {
                return "session.unknown";
            }

            organizationId = reader.GetGuid(0);
            checkoutId = reader.GetGuid(1);
            planVersionId = reader.GetGuid(2);
            status = reader.GetString(3);
            amount = reader.GetInt64(4);
        }

        if (status != "pending")
        {
            return "session.closed";
        }

        var newStatus = e.Type switch
        {
            BillingEventTypes.CheckoutCompleted => "succeeded",
            BillingEventTypes.CheckoutFailed => "failed",
            _ => "canceled"
        };
        await using (var close = unitOfWork.Command(
            "UPDATE billing.checkout_sessions SET status = $3, completed_at = $4 WHERE organization_id = $1 AND id = $2",
            organizationId, checkoutId, newStatus, now))
        {
            await close.ExecuteNonQueryAsync(cancellationToken);
        }

        var current = await SubscriptionLedger.LockLiveAsync(unitOfWork, organizationId, cancellationToken);
        var plan = await SubscriptionLedger.PlanAsync(unitOfWork, planVersionId, cancellationToken);
        if (newStatus == "failed" && current is not null)
        {
            await SubscriptionLedger.InvoiceAsync(unitOfWork, current, plan.VersionId, "subscription", "failed", amount, null, null, provider.Key, null, null, null, e.FailureCode ?? "card_declined", cancellationToken);
        }

        await AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(organizationId, "system", null, $"billing.checkout.{newStatus}", "checkout", checkoutId, actor.CorrelationId, new { plan = plan.Key, provider = provider.Key }),
            cancellationToken);
        if (newStatus != "succeeded")
        {
            return null;
        }

        await SubscriptionLedger.SavePaymentMethodAsync(unitOfWork, organizationId, provider.Key, e.CustomerRef, e.PaymentMethodRef, e.CardLast4, cancellationToken);
        var (start, end) = SubscriptionRules.FirstPaidPeriod(current?.State ?? SubscriptionStates.Canceled, current?.TrialEndsAt, now);
        var paid = current is null
            ? new SubscriptionRow(
                organizationId, Guid.CreateVersion7(), plan.VersionId, plan.Key, plan.PriceMinor, SubscriptionStates.Active, null, start, end, null, false, null, 0, null, null, null,
                provider.Key, e.PaymentMethodRef)
            : current with
            {
                PlanVersionId = plan.VersionId,
                PlanKey = plan.Key,
                PriceMinor = plan.PriceMinor,
                State = SubscriptionStates.Active,
                CurrentPeriodStart = start,
                CurrentPeriodEnd = end,
                GraceEndsAt = null,
                CancelAtPeriodEnd = false,
                PendingPlanVersionId = null,
                RetryCount = 0,
                NextRetryAt = null,
                RestrictedAt = null,
                PaymentMethodRef = e.PaymentMethodRef
            };
        await SubscriptionLedger.SaveAsync(unitOfWork, current, paid, "paid", actor, new { plan = plan.Key, provider = provider.Key, checkout = checkoutId }, cancellationToken);
        await SubscriptionLedger.InvoiceAsync(
            unitOfWork, paid, plan.VersionId, "subscription", "paid", amount, start, end, provider.Key, e.PaymentRef, e.DocumentNumber, e.DocumentUrl, null, cancellationToken);
        return null;
    }
}
