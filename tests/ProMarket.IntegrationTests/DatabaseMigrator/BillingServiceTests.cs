using FluentAssertions;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Billing;
using ProMarket.Platform.Modules.Organizations.Application;
using ProMarket.Platform.Modules.Organizations.Infrastructure;
using Xunit;

namespace ProMarket.IntegrationTests.DatabaseMigrator;

/// <summary>Thin billing on PostgreSQL 18 (docs/28, Kris's plan of 2026-10-15).</summary>
public sealed class BillingServiceTests(PostgresFixture postgres) : IClassFixture<PostgresFixture>
{
    [Fact]
    public async Task ANewBusiness_StartsAThirtyDayTrial_WithEverythingInPro()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var owner = await StudioAsync(db);

        var billing = await new BillingService(db).GetAsync(owner, CancellationToken.None);

        billing.State.Should().Be("trialing");
        billing.Plan.PlanKey.Should().Be("trial");
        billing.Plan.PriceMinor.Should().Be(0);
        billing.Provider.Should().Be("manual");
        billing.TrialEndsAt.Should().BeCloseTo(DateTimeOffset.UtcNow.AddDays(30), TimeSpan.FromMinutes(5));
        billing.Entitlements["directory.listed"].GetBoolean().Should().BeTrue();
        billing.Entitlements["review_requests.max"].GetInt32().Should().Be(20);
        billing.NextChargeAt.Should().BeNull("nothing is charged at the end of a trial without a payment on the provider's page");
        (await db.AsMasterAsync("SELECT cause FROM billing.subscription_events WHERE organization_id = $1", owner.OrganizationId)).Should().Be("business_created");
    }

    [Fact]
    public async Task TheOwner_KeepsBillingDetails_AuditedByFieldName()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var owner = await StudioAsync(db);
        var service = new BillingService(db);

        var updated = await service.UpdateAccountAsync(owner, new BillingAccountChanges("billing@example.com", "סטודיו נשימה בע\"מ", "515151515"), null, CancellationToken.None);

        updated.LegalName.Should().Be("סטודיו נשימה בע\"מ");
        updated.BusinessId.Should().Be("515151515");
        (await db.AsMasterAsync("SELECT data::text FROM audit.audit_events WHERE action = 'billing_account.updated'") as string)
            .Should().Contain("legalName").And.NotContain("515151515");
        var invalid = () => service.UpdateAccountAsync(owner, new BillingAccountChanges(null, null, "12"), null, CancellationToken.None);
        (await invalid.Should().ThrowAsync<DomainRuleViolationException>()).Which.Code.Should().Be("businessId.invalid");
    }

    [Fact]
    public async Task StaffInvitations_AreNeverLimitedByThePlan_AndMeCarriesTheSubscription()
    {
        // Decision P-9 (2026-12-25): no plan limits the number of users, and migration 0140 removed `staff.max`.
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var owner = await StudioAsync(db);
        (await db.AsMasterAsync("SELECT count(*) FROM billing.plan_entitlements WHERE key = 'staff.max'")).Should().Be(0L);
        var invitations = new InvitationService(db, new ProMarket.Platform.Modules.Identity.Infrastructure.AccountProfiles(db), new ProMarket.Platform.Modules.Identity.Infrastructure.AttemptLimiter(db));

        // More owners-side seats than any old plan allowed (the trial had 3, Team 6), staff and admins alike.
        for (var i = 0; i < 8; i++)
        {
            await invitations.CreateAsync(owner, $"staff{i}@example.com", i % 2 == 0 ? MembershipRole.Staff : MembershipRole.Admin, CancellationToken.None);
        }

        (await db.AsMasterAsync("SELECT count(*) FROM organizations.invitations WHERE status = 'pending'")).Should().Be(8L);

        var mine = (await new MembershipDirectory(db).ListForAccountAsync(owner.UserAccountId, CancellationToken.None)).Single();
        mine.SubscriptionState.Should().Be("trialing");
        mine.EntitlementsJson.Should().Contain("directory.listed").And.NotContain("staff.max");
    }

    [Fact]
    public async Task Migration0140_MovesATeamBusinessToPro_AndKeepsTheTeamVersionHiddenForItsHistory()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var owner = await StudioAsync(db);
        var subscription = (Guid)(await db.AsMasterAsync("SELECT id FROM billing.subscriptions WHERE organization_id = $1", owner.OrganizationId))!;

        // The state 0140 found: the Team plan of 0109, a paying Team business with an invoice, an open Team checkout
        // and a seat override.
        await db.AsMasterAsync("INSERT INTO billing.plans (id, key, display_name, created_at) VALUES ('00000000-0000-7000-8000-0000000000b9', 'team', 'צוות', now())");
        await db.AsMasterAsync("INSERT INTO billing.plan_versions (id, plan_id, version, price_minor, currency, interval, is_public, created_at) VALUES ('00000000-0000-7000-8000-0000000000ba', '00000000-0000-7000-8000-0000000000b9', 1, 12900, 'ILS', 'month', true, now())");
        await db.AsMasterAsync("INSERT INTO billing.plan_entitlements (plan_version_id, key, value) VALUES ('00000000-0000-7000-8000-0000000000ba', 'staff.max', '6'), ('00000000-0000-7000-8000-0000000000b8', 'staff.max', '3')");
        await db.AsMasterAsync("UPDATE billing.subscriptions SET plan_version_id = '00000000-0000-7000-8000-0000000000ba', state = 'active' WHERE id = $1", subscription);
        await db.AsMasterAsync(
            "INSERT INTO billing.invoices (organization_id, id, subscription_id, plan_version_id, kind, status, amount_minor, provider, created_at) VALUES ($1, $2, $3, '00000000-0000-7000-8000-0000000000ba', 'subscription', 'paid', 12900, 'fake', now())",
            owner.OrganizationId, Guid.CreateVersion7(), subscription);
        await db.AsMasterAsync(
            "INSERT INTO billing.checkout_sessions (organization_id, id, plan_version_id, provider, provider_session_ref, amount_minor, created_by, created_at, expires_at) VALUES ($1, $2, '00000000-0000-7000-8000-0000000000ba', 'fake', 'tok-0140', 12900, $3, now(), now() + interval '1 hour')",
            owner.OrganizationId, Guid.CreateVersion7(), owner.UserAccountId);
        await db.AsMasterAsync(
            "INSERT INTO billing.entitlement_overrides (organization_id, key, value, reason, created_by_operator, created_at) VALUES ($1, 'staff.max', '10', 'test', $2, now())",
            owner.OrganizationId, Guid.CreateVersion7());

        await db.AsMasterAsync(Script("0140_no_seat_limits.sql"));

        (await db.AsMasterAsync("SELECT plan_version_id FROM billing.subscriptions WHERE id = $1", subscription)).Should().Be(Guid.Parse("00000000-0000-7000-8000-0000000000b8"));
        (await db.AsMasterAsync("SELECT count(*) FROM billing.subscription_events WHERE subscription_id = $1 AND cause = 'plan_retired'", subscription)).Should().Be(1L);
        (await db.AsMasterAsync("SELECT status FROM billing.checkout_sessions WHERE provider_session_ref = 'tok-0140'")).Should().Be("canceled");
        (await db.AsMasterAsync("SELECT is_public FROM billing.plan_versions WHERE id = '00000000-0000-7000-8000-0000000000ba'")).Should().Be(false, "an invoice still names it");
        (await db.AsMasterAsync("SELECT count(*) FROM billing.plan_entitlements WHERE key = 'staff.max'")).Should().Be(0L);
        (await db.AsMasterAsync("SELECT count(*) FROM billing.entitlement_overrides WHERE key = 'staff.max'")).Should().Be(0L);
        (await new BillingService(db).ListPublicPlansAsync(CancellationToken.None)).Select(p => p.PlanKey).Should().Equal("founders", "pro");
        (await new BillingService(db).GetAsync(owner, CancellationToken.None)).Plan.PlanKey.Should().Be("pro");
    }

    private static string Script(string name)
    {
        var assembly = typeof(ProMarket.DatabaseMigrator.MigrationRunner).Assembly;
        var resource = assembly.GetManifestResourceNames().Single(n => n.EndsWith(name, StringComparison.Ordinal));
        using var reader = new StreamReader(assembly.GetManifestResourceStream(resource)!);
        return reader.ReadToEnd();
    }

    [Fact]
    public async Task OnlyOwnersAndAdmins_SeeBilling_AndOnlyOwnersChangeIt()
    {
        SystemRoles.Owner.Permissions.Should().Contain([Permissions.BillingView, Permissions.BillingManage]);
        SystemRoles.Admin.Permissions.Should().Contain(Permissions.BillingView).And.NotContain(Permissions.BillingManage);
        SystemRoles.Staff.Permissions.Should().NotContain(Permissions.BillingView);

        await using var db = await MigratedDatabase.CreateAsync(postgres);
        (await db.AsMasterAsync("SELECT count(*) FROM authz.role_permissions WHERE permission_key LIKE 'billing.%'")).Should().Be(3L);
        (await new BillingService(db).ListPublicPlansAsync(CancellationToken.None)).Select(p => $"{p.PlanKey} {p.PriceMinor}")
            .Should().Equal(["founders 4900", "pro 6900"], "the trial is not sold and Team is retired (docs/53 section 2, P-9)");
    }

    private static async Task<TenantContext> StudioAsync(MigratedDatabase db)
    {
        var id = Guid.CreateVersion7();
        await db.AsMasterAsync(
            "INSERT INTO identity.user_accounts (id, status, email, email_verified, identity_synced_at, created_at, updated_at) VALUES ($1, 'active', 'owner@example.com', true, now(), now(), now())",
            id);
        var studio = await new OrganizationService(db).CreateAsync(new AccountSnapshot(id, AccountStatus.Active, true), new NewOrganization("Main", "studio-main", null, null), "c", CancellationToken.None);
        var membership = (await new MembershipDirectory(db).FindAsync(id, studio.Id, CancellationToken.None))!;
        return new TenantContext(studio.Id, id, membership.MembershipId, MembershipRole.Owner, OrganizationStatus.Active, "test");
    }
}
