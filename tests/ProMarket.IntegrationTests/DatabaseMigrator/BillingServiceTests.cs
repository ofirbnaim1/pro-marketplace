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
    public async Task StaffInvitations_StopAtStaffMax_AndMeCarriesTheSubscription()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var owner = await StudioAsync(db);
        await db.AsMasterAsync(
            "INSERT INTO billing.entitlement_overrides (organization_id, key, value, reason, created_by_operator, created_at) VALUES ($1, 'staff.max', '2', 'test', $2, now())",
            owner.OrganizationId, Guid.CreateVersion7());
        var invitations = new InvitationService(db, new ProMarket.Platform.Modules.Identity.Infrastructure.AccountProfiles(db), new ProMarket.Platform.Modules.Identity.Infrastructure.AttemptLimiter(db));

        await invitations.CreateAsync(owner, "staff@example.com", MembershipRole.Staff, CancellationToken.None);
        var second = () => invitations.CreateAsync(owner, "admin@example.com", MembershipRole.Admin, CancellationToken.None);
        (await second.Should().ThrowAsync<DomainRuleViolationException>()).Which.Code.Should().Be("entitlement.limit_reached");
        await invitations.CreateAsync(owner, "client@example.com", MembershipRole.Client, CancellationToken.None);

        // An expired invitation no longer holds a seat (review on #105).
        await db.AsMasterAsync("UPDATE organizations.invitations SET expires_at = now() - interval '1 day' WHERE email = 'staff@example.com'");
        await invitations.CreateAsync(owner, "admin@example.com", MembershipRole.Admin, CancellationToken.None);

        var mine = (await new MembershipDirectory(db).ListForAccountAsync(owner.UserAccountId, CancellationToken.None)).Single();
        mine.SubscriptionState.Should().Be("trialing");
        mine.EntitlementsJson.Should().Contain("\"staff.max\": 2");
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
            .Should().Equal(["founders 4900", "pro 6900", "team 12900"], "the trial is not sold (docs/53 section 2)");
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
