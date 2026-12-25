using System.Text;
using FluentAssertions;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Billing;
using ProMarket.Platform.Modules.Billing.Providers;
using ProMarket.Platform.Modules.Organizations.Application;
using ProMarket.Platform.Modules.Organizations.Infrastructure;
using Xunit;

namespace ProMarket.IntegrationTests.DatabaseMigrator;

/// <summary>
/// The referral program and the lifecycle nudges on PostgreSQL 18 (migration 0180, docs/53 section 8, GROW-2): a
/// referred business's first paid month gives its referrer a free month (capped at 12 a year) and itself one,
/// self-referrals are refused, and each nudge goes out once. Fictional businesses.
/// </summary>
public sealed class ReferralAndNudgeTests(PostgresFixture postgres) : IClassFixture<PostgresFixture>
{
    private const string AirConditioning = "00000000-0000-7000-8000-00000000c001";
    private const string Raanana = "00000000-0000-7000-8000-00000000d001";
    private static readonly FakePaymentProvider Fake = new(Encoding.UTF8.GetBytes("integration-test-fake-provider"));
    private static readonly PaymentProviders Providers = new([Fake, new GrowPaymentProvider(), new PayPlusPaymentProvider()], "fake");
    private static readonly CancellationToken None = CancellationToken.None;

    [Fact]
    public async Task AReferredBusinesssFirstPaidMonth_GivesBothAFreeMonth_Once()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var referrals = new ReferralService(db);
        var referrer = await BusinessAsync(db, "ref-sharon");
        var code = (await referrals.GetAsync(referrer.Tenant, None)).Code;
        (await referrals.GetAsync(referrer.Tenant, None)).Code.Should().Be(code, "the code is stable");
        var invited = await BusinessAsync(db, "ref-negev");

        (await referrals.RecordAsync(invited.Account, invited.Tenant.OrganizationId, code.ToLowerInvariant(), "c", None)).Should().BeTrue();
        (await referrals.RecordAsync(invited.Account, invited.Tenant.OrganizationId, code, "c", None)).Should().BeFalse("a business is referred once");
        (await referrals.GetAsync(referrer.Tenant, None)).Invited.Should().ContainSingle()
            .Which.Should().BeEquivalentTo(new { BusinessName = "Ref Negev", Status = "joined" }, o => o.ExcludingMissingMembers());
        (await CreditsAsync(db, referrer.Tenant, "referral")).Should().Be(0L, "nothing before the first payment");

        await PayAsync(db, invited.Tenant);

        var after = await referrals.GetAsync(referrer.Tenant, None);
        after.Invited.Single().Status.Should().Be("credited");
        after.CreditsThisYear.Should().Be(1);
        (await CreditsAsync(db, referrer.Tenant, "referral")).Should().Be(1L);
        (await CreditsAsync(db, invited.Tenant, "referral_welcome")).Should().Be(1L);
        (await new BillingService(db, Providers).GetAsync(referrer.Tenant, None)).CreditMonths.Should().Be(1);
        (await InboxAsync(db, referrer.Tenant, "referral.credited")).Should().Be(1L);
        (await InboxAsync(db, invited.Tenant, "referral.welcome")).Should().Be(1L);
        (await db.AsMasterAsync("SELECT count(*) FROM audit.audit_events WHERE organization_id = $1 AND action = 'billing.referral.credited'", referrer.Tenant.OrganizationId)).Should().Be(1L);
    }

    [Fact]
    public async Task ReplayingTheFirstPayment_NeverGivesASecondCredit()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var referrals = new ReferralService(db);
        var referrer = await BusinessAsync(db, "replay-a");
        var invited = await BusinessAsync(db, "replay-b");
        await referrals.RecordAsync(invited.Account, invited.Tenant.OrganizationId, (await referrals.GetAsync(referrer.Tenant, None)).Code, "c", None);
        await PayAsync(db, invited.Tenant);

        // The same referral reset to `joined` (as a replayed payment would find it) hits the unique credit per referral.
        await db.AsMasterAsync("UPDATE billing.referrals SET status = 'joined'");
        await using (var unitOfWork = await ProMarket.Platform.BuildingBlocks.Persistence.UnitOfWork.BeginAsync(db, ProMarket.Platform.BuildingBlocks.Persistence.DatabaseRole.Platform, null, null, None))
        {
            await ReferralService.OnFirstPaymentAsync(unitOfWork, invited.Tenant.OrganizationId, "replay", None);
            await unitOfWork.CommitAsync(None);
        }

        (await CreditsAsync(db, referrer.Tenant, "referral")).Should().Be(1L);
        (await CreditsAsync(db, invited.Tenant, "referral_welcome")).Should().Be(1L);
    }

    [Fact]
    public async Task ASelfReferral_AnUnknownCode_AndABadCode_AreNotRecorded()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var referrals = new ReferralService(db);
        var referrer = await BusinessAsync(db, "self-owner");
        var code = (await referrals.GetAsync(referrer.Tenant, None)).Code;
        var second = await new OrganizationService(db).CreateAsync(
            new AccountSnapshot(referrer.Account, AccountStatus.Active, true), new NewOrganization("Second Business", "self-second", null, null), "c", None);

        (await referrals.RecordAsync(referrer.Account, second.Id, code, "c", None)).Should().BeFalse("the same owner account cannot refer its own other business");
        (await referrals.RecordAsync(referrer.Account, referrer.Tenant.OrganizationId, code, "c", None)).Should().BeFalse("nor itself");
        var stranger = await BusinessAsync(db, "self-stranger");
        (await referrals.RecordAsync(stranger.Account, stranger.Tenant.OrganizationId, "ZZZZZZZZ", "c", None)).Should().BeFalse();
        (await referrals.RecordAsync(stranger.Account, stranger.Tenant.OrganizationId, "not a code", "c", None)).Should().BeFalse();
        (await referrals.RecordAsync(stranger.Account, stranger.Tenant.OrganizationId, null, "c", None)).Should().BeFalse();
        (await db.AsMasterAsync("SELECT count(*) FROM billing.referrals")).Should().Be(0L);
    }

    [Fact]
    public async Task AtTheYearlyCap_TheReferrerGetsNoCredit_ButTheInvitedBusinessStillDoes()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var referrals = new ReferralService(db);
        var referrer = await BusinessAsync(db, "cap-a");
        var code = (await referrals.GetAsync(referrer.Tenant, None)).Code;
        for (var i = 0; i < 12; i++)
        {
            await db.AsMasterAsync(
                "INSERT INTO billing.credits (organization_id, id, reason, referral_id, created_at) VALUES ($1, gen_random_uuid(), 'referral', gen_random_uuid(), now() - interval '100 days')",
                referrer.Tenant.OrganizationId);
        }

        var invited = await BusinessAsync(db, "cap-b");
        await referrals.RecordAsync(invited.Account, invited.Tenant.OrganizationId, code, "c", None);
        await PayAsync(db, invited.Tenant);

        (await referrals.GetAsync(referrer.Tenant, None)).Invited.Single().Status.Should().Be("paid");
        (await CreditsAsync(db, referrer.Tenant, "referral")).Should().Be(12L);
        (await CreditsAsync(db, invited.Tenant, "referral_welcome")).Should().Be(1L);
        (await db.AsMasterAsync("SELECT count(*) FROM audit.audit_events WHERE organization_id = $1 AND action = 'billing.referral.cap_reached'", referrer.Tenant.OrganizationId)).Should().Be(1L);

        // Credits older than a year no longer count against the cap.
        await db.AsMasterAsync("UPDATE billing.credits SET created_at = now() - interval '400 days' WHERE reason = 'referral' AND organization_id = $1", referrer.Tenant.OrganizationId);
        (await referrals.GetAsync(referrer.Tenant, None)).CreditsThisYear.Should().Be(0);
    }

    [Fact]
    public async Task TheTrialNudges_GoOutOnceEach_AndNeverToABusinessThatPaid()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var job = new LifecycleNudgeJob(db);
        var week = await BusinessAsync(db, "trial-week");
        var far = await BusinessAsync(db, "trial-far");
        var paid = await BusinessAsync(db, "trial-paid");
        await PayAsync(db, paid.Tenant);
        await db.AsMasterAsync("UPDATE billing.subscriptions SET trial_ends_at = now() + interval '6 days' WHERE organization_id = $1", week.Tenant.OrganizationId);
        await db.AsMasterAsync("UPDATE billing.subscriptions SET trial_ends_at = now() + interval '20 days' WHERE organization_id = $1", far.Tenant.OrganizationId);

        var first = await job.RunAsync(DateTimeOffset.UtcNow, None);
        var again = await job.RunAsync(DateTimeOffset.UtcNow, None);

        first.TrialWeek.Should().Be(1);
        first.TrialSoon.Should().Be(0);
        again.Total.Should().Be(0, "a nudge goes out once");
        (await InboxAsync(db, week.Tenant, "nudge.trial_week")).Should().Be(1L);
        (await InboxAsync(db, far.Tenant, "nudge.trial_week")).Should().Be(0L);
        (await InboxAsync(db, paid.Tenant, "nudge.trial_week")).Should().Be(0L);
        var body = (string)(await db.AsMasterAsync("SELECT body FROM notifications.inbox_items WHERE organization_id = $1 AND kind = 'nudge.trial_week'", week.Tenant.OrganizationId))!;
        body.Should().Contain("/o/trial-week/billing");
        (await db.AsMasterAsync("SELECT count(*) FROM notifications.requests WHERE organization_id = $1 AND kind = 'nudge.trial_week'", week.Tenant.OrganizationId)).Should().Be(1L);

        await db.AsMasterAsync("UPDATE billing.subscriptions SET trial_ends_at = now() + interval '30 hours' WHERE organization_id = $1", week.Tenant.OrganizationId);
        var soon = await job.RunAsync(DateTimeOffset.UtcNow, None);
        soon.TrialSoon.Should().Be(1);
        (await job.RunAsync(DateTimeOffset.UtcNow, None)).Total.Should().Be(0);
        (await InboxAsync(db, week.Tenant, "nudge.trial_soon")).Should().Be(1L);
    }

    [Fact]
    public async Task APageNotListedThreeDaysAfterSignUp_GetsOneNoticeNamingWhatIsMissing()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var job = new LifecycleNudgeJob(db);
        var stuck = await BusinessAsync(db, "page-stuck");
        var fresh = await BusinessAsync(db, "page-fresh");
        var listed = await ListedBusinessAsync(db, "page-listed");
        await db.AsMasterAsync("UPDATE organizations.organizations SET created_at = now() - interval '4 days' WHERE id IN ($1, $2)", stuck.Tenant.OrganizationId, listed.Tenant.OrganizationId);
        await db.AsMasterAsync("UPDATE organizations.organizations SET created_at = now() - interval '1 day' WHERE id = $1", fresh.Tenant.OrganizationId);

        (await job.RunAsync(DateTimeOffset.UtcNow, None)).PageIncomplete.Should().Be(1);
        (await job.RunAsync(DateTimeOffset.UtcNow, None)).PageIncomplete.Should().Be(0);

        (await InboxAsync(db, stuck.Tenant, "nudge.page_incomplete")).Should().Be(1L);
        (await InboxAsync(db, fresh.Tenant, "nudge.page_incomplete")).Should().Be(0L);
        (await InboxAsync(db, listed.Tenant, "nudge.page_incomplete")).Should().Be(0L);
        var body = (string)(await db.AsMasterAsync("SELECT body FROM notifications.inbox_items WHERE organization_id = $1 AND kind = 'nudge.page_incomplete'", stuck.Tenant.OrganizationId))!;
        body.Should().Contain("אימות זהות").And.Contain("תחום עיסוק").And.Contain("עיר שירות").And.Contain("תמונה").And.Contain("/o/page-stuck/business");
        body.Should().NotContain("subscription", "billing has its own nudges");
    }

    [Fact]
    public async Task AnInquiryUnansweredForADay_IsRemindedOncePerInquiry()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var job = new LifecycleNudgeJob(db);
        var business = await ListedBusinessAsync(db, "inq-waiting");
        var waiting = await InquiryAsync(db, business.Tenant, TimeSpan.FromHours(30), replied: false);
        await InquiryAsync(db, business.Tenant, TimeSpan.FromHours(30), replied: true);
        await InquiryAsync(db, business.Tenant, TimeSpan.FromHours(3), replied: false);
        await InquiryAsync(db, business.Tenant, TimeSpan.FromDays(9), replied: false);

        (await job.RunAsync(DateTimeOffset.UtcNow, None)).InquiryWaiting.Should().Be(1);
        (await job.RunAsync(DateTimeOffset.UtcNow, None)).InquiryWaiting.Should().Be(0);

        (await InboxAsync(db, business.Tenant, "nudge.inquiry_waiting")).Should().Be(1L);
        var body = (string)(await db.AsMasterAsync("SELECT body FROM notifications.inbox_items WHERE organization_id = $1 AND kind = 'nudge.inquiry_waiting'", business.Tenant.OrganizationId))!;
        body.Should().Contain($"/o/inq-waiting/inquiries/{waiting}");
    }

    [Fact]
    public async Task AFailedRenewal_TellsTheOwnersOnce()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var job = new LifecycleNudgeJob(db);
        var late = await BusinessAsync(db, "late-pay");
        await PayAsync(db, late.Tenant);
        await db.AsMasterAsync("UPDATE billing.subscriptions SET state = 'past_due', grace_ends_at = now() + interval '5 days' WHERE organization_id = $1", late.Tenant.OrganizationId);

        (await job.RunAsync(DateTimeOffset.UtcNow, None)).PaymentFailed.Should().Be(1);
        (await job.RunAsync(DateTimeOffset.UtcNow, None)).PaymentFailed.Should().Be(0);

        (await InboxAsync(db, late.Tenant, "nudge.payment_failed")).Should().Be(1L);
    }

    private static async Task<long> CreditsAsync(MigratedDatabase db, TenantContext owner, string reason) =>
        (long)(await db.AsMasterAsync("SELECT count(*) FROM billing.credits WHERE organization_id = $1 AND reason = $2", owner.OrganizationId, reason))!;

    private static async Task<long> InboxAsync(MigratedDatabase db, TenantContext owner, string kind) =>
        (long)(await db.AsMasterAsync("SELECT count(*) FROM notifications.inbox_items WHERE organization_id = $1 AND kind = $2", owner.OrganizationId, kind))!;

    /// <summary>Chooses the pro plan and pays on the fake page: the business's first paid month.</summary>
    private static async Task PayAsync(MigratedDatabase db, TenantContext owner)
    {
        var change = await new BillingService(db, Providers).ChangePlanAsync(owner, "pro", None);
        await new BillingWebhooks(db, Providers).CompleteFakeCheckoutAsync(change.CheckoutUrl!["/pay/fake/".Length..], "succeeded", false, None);
    }

    /// <summary>A new inquiry of the business, `age` old, with or without a first reply.</summary>
    private static async Task<Guid> InquiryAsync(MigratedDatabase db, TenantContext owner, TimeSpan age, bool replied)
    {
        var person = Guid.CreateVersion7();
        var inquiry = Guid.CreateVersion7();
        var at = DateTimeOffset.UtcNow - age;
        await db.AsMasterAsync(
            "INSERT INTO people.people (organization_id, id, display_name, status, source, created_at, updated_at) VALUES ($1, $2, 'לקוחה לדוגמה', 'active', 'inquiry', now(), now())",
            owner.OrganizationId, person);
        await db.AsMasterAsync(
            """
            INSERT INTO marketplace.inquiries (organization_id, id, customer_person_id, trade_id, city_id, description, urgency, status, first_reply_at, last_message_at, customer_read_at, created_at, updated_at)
            VALUES ($1, $2, $3, $4, $5, 'המזגן מטפטף מים', 'today', $6, $7, $8, $8, $8, $8)
            """,
            owner.OrganizationId, inquiry, person, Guid.Parse(AirConditioning), Guid.Parse(Raanana), replied ? "contacted" : "new", replied ? at.AddHours(1) : null, at);
        return inquiry;
    }

    private sealed record Business(TenantContext Tenant, Guid Account);

    private static async Task<Business> ListedBusinessAsync(MigratedDatabase db, string slug)
    {
        var business = await BusinessAsync(db, slug);
        var org = business.Tenant.OrganizationId;
        await db.AsMasterAsync("INSERT INTO marketplace.businesses (organization_id, verification_status, created_at, updated_at) VALUES ($1, 'approved', now(), now())", org);
        await db.AsMasterAsync("INSERT INTO marketplace.business_trades (organization_id, trade_id) VALUES ($1, $2)", org, Guid.Parse(AirConditioning));
        await db.AsMasterAsync("INSERT INTO marketplace.business_cities (organization_id, city_id) VALUES ($1, $2)", org, Guid.Parse(Raanana));
        var picture = Guid.CreateVersion7();
        await db.AsMasterAsync(
            "INSERT INTO media.media_objects (organization_id, id, purpose, owner_id, status, content_type, declared_bytes, created_by, created_at, updated_at) VALUES ($1, $2, 'studio_cover', $1, 'ready', 'image/webp', 100, $1, now(), now())",
            org, picture);
        await db.AsMasterAsync("INSERT INTO marketplace.business_pictures (organization_id, media_id, position) VALUES ($1, $2, 0)", org, picture);
        await db.AsMasterAsync("UPDATE marketplace.businesses SET listed = true WHERE organization_id = $1", org);
        return business;
    }

    private static async Task<Business> BusinessAsync(MigratedDatabase db, string slug)
    {
        var id = Guid.CreateVersion7();
        await db.AsMasterAsync(
            "INSERT INTO identity.user_accounts (id, status, email, email_verified, identity_synced_at, created_at, updated_at) VALUES ($1, 'active', $2, true, now(), now(), now())",
            id, $"{slug}@example.com");
        var name = string.Join(' ', slug.Split('-').Select(w => char.ToUpperInvariant(w[0]) + w[1..]));
        var business = await new OrganizationService(db).CreateAsync(new AccountSnapshot(id, AccountStatus.Active, true), new NewOrganization(name, slug, null, null), "c", None);
        var membership = (await new MembershipDirectory(db).FindAsync(id, business.Id, None))!;
        return new Business(new TenantContext(business.Id, id, membership.MembershipId, MembershipRole.Owner, OrganizationStatus.Active, "test"), id);
    }
}
