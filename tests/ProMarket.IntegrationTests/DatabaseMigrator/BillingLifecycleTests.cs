using System.Text;
using FluentAssertions;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Billing;
using ProMarket.Platform.Modules.Billing.Providers;
using ProMarket.Platform.Modules.Organizations.Application;
using ProMarket.Platform.Modules.Organizations.Infrastructure;
using Xunit;

namespace ProMarket.IntegrationTests.DatabaseMigrator;

/// <summary>
/// ProMarket plans and the subscription lifecycle on PostgreSQL 18 (docs/53, task M-9): the fake provider's hosted page
/// and signed webhooks, upgrades and downgrades, renewals, failures, grace and restriction (R-2), cancellation, the lead
/// guarantee, the founders cap, the operator's actions, and rule R-1 following every change. Fictional businesses.
/// </summary>
public sealed class BillingLifecycleTests(PostgresFixture postgres) : IClassFixture<PostgresFixture>
{
    private const string AirConditioning = "00000000-0000-7000-8000-00000000c001";
    private const string Raanana = "00000000-0000-7000-8000-00000000d001";
    private static readonly FakePaymentProvider Fake = new(Encoding.UTF8.GetBytes("integration-test-fake-provider"));
    private static readonly PaymentProviders Providers = new([Fake, new GrowPaymentProvider(), new PayPlusPaymentProvider()], "fake");
    private static readonly CancellationToken None = CancellationToken.None;

    [Fact]
    public async Task ChoosingAPlan_GoesThroughTheFakePage_AndOnlyTheSignedWebhookActivates()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var owner = await ListedBusinessAsync(db, "mizug-sharon");
        var billing = new BillingService(db, Providers);
        var webhooks = new BillingWebhooks(db, Providers);
        var trialEnds = (await billing.GetAsync(owner, None)).TrialEndsAt!.Value;
        (await ListedAsync(db, owner)).Should().BeTrue("a trialing, approved, complete business is listed (R-1)");

        var change = await billing.ChangePlanAsync(owner, "pro", None);

        change.Outcome.Should().Be("checkout");
        var token = change.CheckoutUrl!["/pay/fake/".Length..];
        change.CheckoutUrl.Should().StartWith("/pay/fake/");
        (await webhooks.GetFakeCheckoutAsync(token, None)).Should().BeEquivalentTo(new FakeCheckoutView("Mizug Sharon", "מקצועי", 6900, "ILS", "pending"));
        (await billing.GetAsync(owner, None)).State.Should().Be("trialing", "the redirect back is never a payment");

        var back = await webhooks.CompleteFakeCheckoutAsync(token, "succeeded", declineRenewals: false, None);

        back.Should().Be($"/o/mizug-sharon/billing?checkout={change.CheckoutId}");
        var paid = await billing.GetAsync(owner, None);
        paid.State.Should().Be("active");
        paid.Plan.PlanKey.Should().Be("pro");
        paid.Provider.Should().Be("fake");
        paid.CardLast4.Should().Be("4242");
        paid.CurrentPeriodEnd.Should().BeCloseTo(trialEnds.AddMonths(1), TimeSpan.FromSeconds(5), "paying during the trial keeps its free days");
        paid.NextChargeMinor.Should().Be(6900);
        (await billing.GetCheckoutAsync(owner, change.CheckoutId!.Value, None)).Status.Should().Be("succeeded");
        var invoice = (await billing.ListInvoicesAsync(owner, None)).Single();
        invoice.Should().BeEquivalentTo(new { Kind = "subscription", Status = "paid", AmountMinor = 6900L, PlanName = "מקצועי" }, o => o.ExcludingMissingMembers());
        invoice.DocumentNumber.Should().StartWith("FAKE-");
        (await ListedAsync(db, owner)).Should().BeTrue();

        var again = () => webhooks.CompleteFakeCheckoutAsync(token, "succeeded", false, None);
        (await again.Should().ThrowAsync<DomainRuleViolationException>()).Which.Code.Should().Be("checkout.closed");
        (await db.AsMasterAsync("SELECT count(*) FROM billing.webhook_inbox")).Should().Be(1L);
        (await db.AsMasterAsync("SELECT count(*) FROM audit.audit_events WHERE action = 'subscription.paid' AND organization_id = $1", owner.OrganizationId)).Should().Be(1L);
    }

    [Fact]
    public async Task Webhooks_AreVerified_AndAppliedOncePerProviderEvent()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var owner = await ListedBusinessAsync(db, "instalator-bar");
        var billing = new BillingService(db, Providers);
        var webhooks = new BillingWebhooks(db, Providers);
        var change = await billing.ChangePlanAsync(owner, "team", None);
        var token = change.CheckoutUrl!["/pay/fake/".Length..];
        var (body, signature) = Fake.CheckoutOutcome(token, "succeeded", false, 12900);
        var headers = new Dictionary<string, string> { [FakePaymentProvider.SignatureHeader] = signature };

        var forged = () => webhooks.ReceiveAsync("fake", new Dictionary<string, string> { [FakePaymentProvider.SignatureHeader] = new string('0', 64) }, body, None);
        (await forged.Should().ThrowAsync<DomainRuleViolationException>()).Which.Code.Should().Be("billing.webhook_invalid");
        var disabled = () => webhooks.ReceiveAsync("grow", headers, body, None);
        (await disabled.Should().ThrowAsync<DomainRuleViolationException>()).Which.Code.Should().Be("billing.provider_not_found");
        (await db.AsMasterAsync("SELECT count(*) FROM billing.webhook_inbox")).Should().Be(0L);

        (await webhooks.ReceiveAsync("fake", headers, body, None)).Result.Should().Be("received");
        (await webhooks.ReceiveAsync("fake", headers, body, None)).Result.Should().Be("duplicate");

        (await billing.GetAsync(owner, None)).Plan.PlanKey.Should().Be("team");
        (await billing.ListInvoicesAsync(owner, None)).Should().ContainSingle();
        (await db.AsMasterAsync("SELECT count(*) FROM billing.subscription_events WHERE organization_id = $1 AND cause = 'paid'", owner.OrganizationId)).Should().Be(1L);
    }

    [Fact]
    public async Task Upgrades_ChargeTheDifferenceNow_AndDowngradesWaitForTheRenewal()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var owner = await ListedBusinessAsync(db, "chashmal-dan");
        var billing = new BillingService(db, Providers);
        await PayAsync(db, billing, owner, "pro");

        var up = await billing.ChangePlanAsync(owner, "team", None);
        up.Outcome.Should().Be("upgraded");
        up.Billing.Plan.PlanKey.Should().Be("team");
        up.Billing.Entitlements["staff.max"].GetInt32().Should().Be(6, "the owner and five staff");
        var proration = (await billing.ListInvoicesAsync(owner, None))[0];
        proration.Kind.Should().Be("proration");
        proration.AmountMinor.Should().BeInRange(1, 6000);

        var down = await billing.ChangePlanAsync(owner, "pro", None);
        down.Outcome.Should().Be("scheduled");
        down.Billing.Plan.PlanKey.Should().Be("team", "a downgrade waits for the end of the paid month");
        down.Billing.PendingPlan!.PlanKey.Should().Be("pro");
        down.Billing.NextChargeMinor.Should().Be(6900);
        (await billing.ListPlanChoicesAsync(owner, None)).Single(c => c.Plan.PlanKey == "pro").Change.Should().Be("scheduled");

        var periodEnd = down.Billing.CurrentPeriodEnd!.Value;
        var summary = await Job(db).RunAsync(periodEnd.AddMinutes(1), null, None);

        summary.Renewed.Should().Be(1);
        var renewed = await billing.GetAsync(owner, None);
        renewed.Plan.PlanKey.Should().Be("pro");
        renewed.PendingPlan.Should().BeNull();
        renewed.CurrentPeriodStart.Should().BeCloseTo(periodEnd, TimeSpan.FromSeconds(1));
        (await billing.ListInvoicesAsync(owner, None))[0].AmountMinor.Should().Be(6900);
        (await Job(db).RunAsync(periodEnd.AddMinutes(2), null, None)).Renewed.Should().Be(0, "a second run on the same day changes nothing");
    }

    [Fact]
    public async Task AFailedRenewal_IsPastDueAndListed_ThenRestrictedAndHidden_UntilThePaymentIsFixed()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var owner = await ListedBusinessAsync(db, "mizug-gal");
        var billing = new BillingService(db, Providers);
        await PayAsync(db, billing, owner, "pro", declineRenewals: true);
        var periodEnd = (await billing.GetAsync(owner, None)).CurrentPeriodEnd!.Value;

        (await Job(db).RunAsync(periodEnd.AddMinutes(1), null, None)).Failed.Should().Be(1);

        var pastDue = await billing.GetAsync(owner, None);
        pastDue.State.Should().Be("past_due");
        pastDue.GraceEndsAt.Should().BeCloseTo(periodEnd.AddDays(7), TimeSpan.FromMinutes(2));
        (await ListedAsync(db, owner)).Should().BeTrue("R-2: listed during the 7 days of grace");
        (await billing.ListInvoicesAsync(owner, None))[0].Should().BeEquivalentTo(new { Status = "failed", FailureCode = "card_declined" }, o => o.ExcludingMissingMembers());

        await Job(db).RunAsync(periodEnd.AddDays(2).AddMinutes(2), null, None);
        (await billing.GetAsync(owner, None)).State.Should().Be("past_due", "a retry that fails keeps the grace");
        (await db.AsMasterAsync("SELECT retry_count FROM billing.subscriptions WHERE organization_id = $1", owner.OrganizationId)).Should().Be((short)1);

        (await Job(db).RunAsync(periodEnd.AddDays(7).AddMinutes(2), null, None)).Restricted.Should().Be(1);
        (await billing.GetAsync(owner, None)).State.Should().Be("restricted");
        (await ListedAsync(db, owner)).Should().BeFalse("hidden after the grace (R-2)");
        (await new MembershipDirectory(db).FindAsync(owner.UserAccountId, owner.OrganizationId, None))!.SubscriptionState.Should().Be("restricted");

        await PayAsync(db, billing, owner, "pro");
        var fixedUp = await billing.GetAsync(owner, None);
        fixedUp.State.Should().Be("active");
        fixedUp.CardLast4.Should().Be("4242");
        (await ListedAsync(db, owner)).Should().BeTrue();
    }

    [Fact]
    public async Task Cancelling_EndsAtThePeriodEnd_CanBeWithdrawn_AndTheBusinessCanComeBack()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var owner = await ListedBusinessAsync(db, "instalator-noa");
        var billing = new BillingService(db, Providers);
        await PayAsync(db, billing, owner, "pro");

        (await billing.CancelAsync(owner, None)).CancelAtPeriodEnd.Should().BeTrue();
        (await billing.ResumeAsync(owner, None)).CancelAtPeriodEnd.Should().BeFalse();
        var canceling = await billing.CancelAsync(owner, None);
        canceling.NextChargeAt.Should().BeNull();
        (await ListedAsync(db, owner)).Should().BeTrue("the page stays listed until the end of the paid month");

        (await Job(db).RunAsync(canceling.CurrentPeriodEnd!.Value.AddMinutes(1), null, None)).Canceled.Should().Be(1);

        var ended = await billing.GetAsync(owner, None);
        ended.State.Should().Be("canceled");
        (await ListedAsync(db, owner)).Should().BeFalse();
        var resume = () => billing.ResumeAsync(owner, None);
        (await resume.Should().ThrowAsync<DomainRuleViolationException>()).Which.Code.Should().Be("billing.not_active");

        await PayAsync(db, billing, owner, "team");
        (await billing.GetAsync(owner, None)).Should().BeEquivalentTo(new { State = "active" }, o => o.ExcludingMissingMembers());
        (await db.AsMasterAsync("SELECT count(*) FROM billing.subscriptions WHERE organization_id = $1", owner.OrganizationId)).Should().Be(2L, "a new subscription after a canceled one");
        (await ListedAsync(db, owner)).Should().BeTrue();
    }

    [Fact]
    public async Task AnUnpaidTrial_IsRestrictedAtItsEnd_AndATrialCancelEndsIt()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var unpaid = await ListedBusinessAsync(db, "mizug-one");
        var leaving = await ListedBusinessAsync(db, "mizug-two");
        var billing = new BillingService(db, Providers);
        await billing.CancelAsync(leaving, None);
        var trialEnds = (await billing.GetAsync(unpaid, None)).TrialEndsAt!.Value;

        var summary = await Job(db).RunAsync(trialEnds.AddMinutes(5), null, None);

        summary.Should().BeEquivalentTo(new { Restricted = 1, Canceled = 1 }, o => o.ExcludingMissingMembers());
        (await billing.GetAsync(unpaid, None)).State.Should().Be("restricted");
        (await billing.GetAsync(leaving, None)).State.Should().Be("canceled");
        (await ListedAsync(db, unpaid)).Should().BeFalse();
        (await db.AsMasterAsync("SELECT cause FROM billing.subscription_events WHERE organization_id = $1 ORDER BY occurred_at DESC LIMIT 1", unpaid.OrganizationId)).Should().Be("trial_ended");
    }

    [Fact]
    public async Task TheLeadGuarantee_CreditsAMonthWithoutInquiries_OncePerPeriod()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var quiet = await ListedBusinessAsync(db, "mizug-shaket");
        var busy = await ListedBusinessAsync(db, "mizug-asuk");
        var billing = new BillingService(db, Providers);
        await PayAsync(db, billing, quiet, "pro");
        await PayAsync(db, billing, busy, "pro");
        var leads = new CountingLeads { [quiet.OrganizationId] = 0, [busy.OrganizationId] = 4 };
        var periodEnd = (await billing.GetAsync(quiet, None)).CurrentPeriodEnd!.Value;

        var summary = await new BillingDailyJob(db, Providers, leads).RunAsync(periodEnd.AddMinutes(1), null, None);

        summary.Should().BeEquivalentTo(new { GuaranteesGranted = 1, Credited = 1, Renewed = 1 }, o => o.ExcludingMissingMembers());
        (await billing.ListInvoicesAsync(quiet, None))[0].Should().BeEquivalentTo(new { Kind = "credit", Status = "credited", AmountMinor = 0L }, o => o.ExcludingMissingMembers());
        (await billing.ListInvoicesAsync(busy, None))[0].Should().BeEquivalentTo(new { Kind = "subscription", Status = "paid", AmountMinor = 6900L }, o => o.ExcludingMissingMembers());
        (await db.AsMasterAsync("SELECT count(*) FROM billing.credits WHERE organization_id = $1 AND applied_at IS NOT NULL", quiet.OrganizationId)).Should().Be(1L);
        (await db.AsMasterAsync("SELECT count(*) FROM notifications.inbox_items WHERE organization_id = $1 AND kind = 'billing.lead_guarantee'", quiet.OrganizationId)).Should().Be(1L);
        (await db.AsMasterAsync("SELECT count(*) FROM audit.audit_events WHERE organization_id = $1 AND action = 'billing.lead_guarantee.granted'", quiet.OrganizationId)).Should().Be(1L);

        // The same period again (a duplicate run): no second credit, so the month is charged.
        await db.AsMasterAsync(
            "UPDATE billing.subscriptions SET current_period_start = $2, current_period_end = $3 WHERE organization_id = $1 AND state = 'active'",
            quiet.OrganizationId, periodEnd.AddMonths(-1), periodEnd);
        var again = await new BillingDailyJob(db, Providers, leads).RunAsync(periodEnd.AddMinutes(2), quiet.OrganizationId, None);
        again.GuaranteesGranted.Should().Be(0);
        (await db.AsMasterAsync("SELECT count(*) FROM billing.credits WHERE organization_id = $1", quiet.OrganizationId)).Should().Be(1L);

        // The real count reads task M-5's inquiries as the platform role (granted by 0109): none for the quiet business.
        (await new SqlLeadActivity(db).CountInquiriesAsync(quiet.OrganizationId, periodEnd.AddMonths(-1), periodEnd, None)).Should().Be(0L);
    }

    [Fact]
    public async Task TheFoundersPrice_NeedsAnArea_AndStopsAtFiftyPerArea()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var billing = new BillingService(db, Providers);
        var noArea = await BusinessAsync(db, "bli-ezor");
        var tooEarly = () => billing.ChangePlanAsync(noArea, "founders", None);
        (await tooEarly.Should().ThrowAsync<DomainRuleViolationException>()).Which.Code.Should().Be("billing.founders_needs_area");

        var owner = await ListedBusinessAsync(db, "meyased");
        (await billing.ListPlanChoicesAsync(owner, None)).Single(c => c.Plan.PlanKey == "founders").Available.Should().BeTrue();
        for (var i = 0; i < 50; i++)
        {
            var other = await ListedBusinessAsync(db, $"meyased-{i:00}");
            await db.AsMasterAsync(
                "UPDATE billing.subscriptions SET plan_version_id = '00000000-0000-7000-8000-0000000000b6', state = 'active' WHERE organization_id = $1",
                other.OrganizationId);
        }

        var choice = (await billing.ListPlanChoicesAsync(owner, None)).Single(c => c.Plan.PlanKey == "founders");
        choice.Available.Should().BeFalse();
        choice.UnavailableReason.Should().Be("billing.founders_full");
        var full = () => billing.ChangePlanAsync(owner, "founders", None);
        (await full.Should().ThrowAsync<DomainRuleViolationException>()).Which.Code.Should().Be("billing.founders_full");
        (await billing.ChangePlanAsync(owner, "pro", None)).Outcome.Should().Be("checkout");
    }

    [Fact]
    public async Task TheOperator_RecordsPayments_GrantsMonths_MovesPlans_AndSimulates()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var owner = await ListedBusinessAsync(db, "manual-pay");
        var webhooks = new BillingWebhooks(db, Providers);
        var operators = new OperatorBillingService(db, Providers, Job(db), webhooks);
        var caller = new OperatorContext(Guid.CreateVersion7(), "ops@example.com", "op-test");

        var paid = await operators.RecordPaymentAsync(caller, owner.OrganizationId, 6900, "transfer", "bank 123", "Paid by bank transfer", None);
        paid.Should().BeEquivalentTo(new { State = "active", PlanKey = "pro", Provider = "manual", HasPaymentMethod = false, Listed = true }, o => o.ExcludingMissingMembers());

        var credited = await operators.GrantCreditAsync(caller, owner.OrganizationId, "No inquiries in December", None);
        credited.CreditMonths.Should().Be(1);

        var team = await operators.SetPlanAsync(caller, owner.OrganizationId, Guid.Parse("00000000-0000-7000-8000-0000000000ba"), "Moved by request", None);
        team.PlanKey.Should().Be("team");

        var renewed = await operators.SimulateAsync(caller, owner.OrganizationId, SimulatedBillingEvents.RenewalDue, None);
        renewed.CreditMonths.Should().Be(0, "the free month paid the renewal");
        renewed.State.Should().Be("active");

        var failed = await operators.SimulateAsync(caller, owner.OrganizationId, SimulatedBillingEvents.PaymentFailed, None);
        failed.State.Should().Be("past_due");
        (await operators.SimulateAsync(caller, owner.OrganizationId, SimulatedBillingEvents.PaymentSucceeded, None)).State.Should().Be("active");

        (await operators.ListAsync("active", None)).Select(s => s.Slug).Should().Equal("manual-pay");

        // A business in its trial that never reached a checkout has no billing account; the operator sees it all the same.
        var trial = await ListedBusinessAsync(db, "trial-only");
        await db.AsMasterAsync("DELETE FROM billing.billing_accounts WHERE organization_id = $1 RETURNING 1", trial.OrganizationId);
        (await operators.ListAsync("trialing", None)).Should().ContainSingle(s => s.Slug == "trial-only")
            .Which.Should().BeEquivalentTo(new { Provider = "manual", HasPaymentMethod = false }, o => o.ExcludingMissingMembers());
        var badReason = () => operators.GrantCreditAsync(caller, owner.OrganizationId, "no", None);
        (await badReason.Should().ThrowAsync<DomainRuleViolationException>()).Which.Code.Should().Be("reason.invalid");
        (await db.AsMasterAsync("SELECT count(*) FROM audit.audit_events WHERE organization_id = $1 AND actor_type = 'operator'", owner.OrganizationId)).Should().BeOfType<long>().Which.Should().BeGreaterThan(3);

        var manual = new OperatorBillingService(db, new PaymentProviders([], "manual"), Job(db), webhooks);
        var simulate = () => manual.SimulateAsync(caller, owner.OrganizationId, SimulatedBillingEvents.RenewalDue, None);
        (await simulate.Should().ThrowAsync<DomainRuleViolationException>()).Which.Code.Should().Be("billing.simulation_unavailable");
        var checkout = () => new BillingService(db, new PaymentProviders([], "manual")).ChangePlanAsync(owner, "founders", None);
        (await checkout.Should().ThrowAsync<DomainRuleViolationException>()).Which.Code.Should().Be("billing.provider_unavailable");
    }

    private static BillingDailyJob Job(MigratedDatabase db) => new(db, Providers, new CountingLeads());

    /// <summary>Chooses a plan and pays on the fake page.</summary>
    private static async Task PayAsync(MigratedDatabase db, BillingService billing, TenantContext owner, string plan, bool declineRenewals = false)
    {
        var change = await billing.ChangePlanAsync(owner, plan, None);
        change.Outcome.Should().Be("checkout");
        await new BillingWebhooks(db, Providers).CompleteFakeCheckoutAsync(change.CheckoutUrl!["/pay/fake/".Length..], "succeeded", declineRenewals, None);
    }

    private static async Task<bool> ListedAsync(MigratedDatabase db, TenantContext owner) =>
        (bool)(await db.AsMasterAsync("SELECT listed FROM marketplace.businesses WHERE organization_id = $1", owner.OrganizationId))!;

    /// <summary>An approved business in Raanana with a trade and a picture: everything R-1 needs but the subscription.</summary>
    private static async Task<TenantContext> ListedBusinessAsync(MigratedDatabase db, string slug)
    {
        var owner = await BusinessAsync(db, slug);
        var org = owner.OrganizationId;
        await db.AsMasterAsync("INSERT INTO marketplace.businesses (organization_id, verification_status, created_at, updated_at) VALUES ($1, 'approved', now(), now())", org);
        await db.AsMasterAsync("INSERT INTO marketplace.business_trades (organization_id, trade_id) VALUES ($1, $2)", org, Guid.Parse(AirConditioning));
        await db.AsMasterAsync("INSERT INTO marketplace.business_cities (organization_id, city_id) VALUES ($1, $2)", org, Guid.Parse(Raanana));
        var picture = Guid.CreateVersion7();
        await db.AsMasterAsync(
            "INSERT INTO media.media_objects (organization_id, id, purpose, owner_id, status, content_type, declared_bytes, created_by, created_at, updated_at) VALUES ($1, $2, 'studio_cover', $1, 'ready', 'image/webp', 100, $1, now(), now())",
            org, picture);
        await db.AsMasterAsync("INSERT INTO marketplace.business_pictures (organization_id, media_id, position) VALUES ($1, $2, 0)", org, picture);
        await db.AsMasterAsync("UPDATE marketplace.businesses SET listed = true WHERE organization_id = $1", org);
        return owner;
    }

    private static async Task<TenantContext> BusinessAsync(MigratedDatabase db, string slug)
    {
        var id = Guid.CreateVersion7();
        await db.AsMasterAsync(
            "INSERT INTO identity.user_accounts (id, status, email, email_verified, identity_synced_at, created_at, updated_at) VALUES ($1, 'active', $2, true, now(), now(), now())",
            id, $"{slug}@example.com");
        var name = string.Join(' ', slug.Split('-').Select(w => char.ToUpperInvariant(w[0]) + w[1..]));
        var business = await new OrganizationService(db).CreateAsync(new AccountSnapshot(id, AccountStatus.Active, true), new NewOrganization(name, slug, null, null), "c", None);
        var membership = (await new MembershipDirectory(db).FindAsync(id, business.Id, None))!;
        return new TenantContext(business.Id, id, membership.MembershipId, MembershipRole.Owner, OrganizationStatus.Active, "test");
    }

    /// <summary>Inquiry counts per business; a business not set has no data (null).</summary>
    private sealed class CountingLeads : Dictionary<Guid, long>, ILeadActivity
    {
        public Task<long?> CountInquiriesAsync(Guid organizationId, DateTimeOffset periodStart, DateTimeOffset periodEnd, CancellationToken cancellationToken) =>
            Task.FromResult(TryGetValue(organizationId, out var count) ? count : (long?)null);
    }
}
