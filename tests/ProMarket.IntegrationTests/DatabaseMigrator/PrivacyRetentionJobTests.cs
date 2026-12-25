using FluentAssertions;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Organizations.Application;
using ProMarket.Platform.Modules.Organizations.Infrastructure;
using ProMarket.Platform.Modules.Privacy.Application;
using Xunit;

namespace ProMarket.IntegrationTests.DatabaseMigrator;

/// <summary>
/// The marketplace's privacy retention as the platform role (task PRIV-1): an inquiry's chat goes 24 months after its
/// last activity, review links and phone sign-in challenges by their periods; everything newer stays; twice is safe.
/// </summary>
public sealed class PrivacyRetentionJobTests(PostgresFixture postgres) : IClassFixture<PostgresFixture>
{
    private const string AirConditioning = "00000000-0000-7000-8000-00000000c001";
    private const string Raanana = "00000000-0000-7000-8000-00000000d001";

    [Fact]
    public async Task TheJob_RemovesOldChatsLinksAndCodes_KeepsRecentOnes_Idempotently()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var owner = await BusinessAsync(db);
        var org = owner.OrganizationId;
        var customer = Guid.CreateVersion7();
        await db.AsMasterAsync(
            "INSERT INTO identity.user_accounts (id, status, email, email_verified, display_name, identity_synced_at, created_at, updated_at) VALUES ($1, 'active', 'noa@example.com', true, 'נועה', now(), now(), now())",
            customer);
        var person = Guid.CreateVersion7();
        await db.AsMasterAsync(
            "INSERT INTO people.people (organization_id, id, display_name, status, user_account_id, source, created_at, updated_at) VALUES ($1, $2, 'נועה', 'active', $3, 'inquiry', now(), now())",
            org, person, customer);

        // An inquiry finished 25 months ago, with a picture in its chat (goes); one from last month (stays).
        var old = await InquiryAsync(db, org, customer, person, "now() - interval '25 months'", "won");
        var picture = Guid.CreateVersion7();
        await db.AsMasterAsync(
            "INSERT INTO media.media_objects (organization_id, id, purpose, owner_id, status, content_type, declared_bytes, created_by, created_at, updated_at) VALUES ($1, $2, 'business_picture', $1, 'ready', 'image/webp', 100, $1, now(), now())",
            org, picture);
        await MessageAsync(db, org, old, "customer", "המזגן מטפטף", null, "now() - interval '25 months'");
        await MessageAsync(db, org, old, "business", null, picture, "now() - interval '25 months'");
        var recent = await InquiryAsync(db, org, customer, person, "now() - interval '1 month'", "contacted");
        await MessageAsync(db, org, recent, "customer", "עדיין מטפטף", null, "now() - interval '1 month'");

        // Review links: unused and expired 40 days ago (goes), unused and expired 10 days ago (stays), used 200 days
        // ago (loses its phone hash and label), used 10 days ago (keeps them).
        var gone = await LinkAsync(db, org, usedAt: null, expiresAt: "now() - interval '40 days'");
        var kept = await LinkAsync(db, org, usedAt: null, expiresAt: "now() - interval '10 days'");
        var oldUsed = await LinkAsync(db, org, usedAt: "now() - interval '200 days'", expiresAt: "now() - interval '190 days'");
        var newUsed = await LinkAsync(db, org, usedAt: "now() - interval '10 days'", expiresAt: "now() + interval '20 days'");

        // Phone sign-in challenges: two days old (goes), a minute old (stays).
        await ChallengeAsync(db, "now() - interval '2 days'");
        await ChallengeAsync(db, "now() - interval '1 minute'");

        var job = new PrivacyRetentionJob(db, TimeProvider.System, PrivacyRetentionPolicy.Default);
        var first = await job.RunAsync(CancellationToken.None);
        var second = await job.RunAsync(CancellationToken.None);

        first.Should().Be(new PrivacyRetentionResult(1, 2, 1, 1, 1, 1));
        second.Should().Be(new PrivacyRetentionResult(0, 0, 0, 0, 0, 0), "running twice changes nothing");

        // The old inquiry keeps its row for the business's inbox, without the words.
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.inquiry_messages WHERE inquiry_id = $1", old)).Should().Be(0L);
        (await db.AsMasterAsync("SELECT description || '|' || coalesce(neighbourhood, '-') || '|' || status || '|' || (purged_at IS NOT NULL) FROM marketplace.inquiries WHERE id = $1", old))
            .Should().Be($"{PrivacyRetentionJob.RemovedText}|-|won|true");
        (await db.AsMasterAsync("SELECT status FROM media.media_objects WHERE id = $1", picture)).Should().Be("deleted");
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.inquiry_messages WHERE inquiry_id = $1", recent)).Should().Be(1L);
        (await db.AsMasterAsync("SELECT neighbourhood FROM marketplace.inquiries WHERE id = $1", recent)).Should().Be("מרכז");

        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.review_requests WHERE id = ANY($1)", new[] { gone, kept })).Should().Be(1L);
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.review_requests WHERE id = $1", kept)).Should().Be(1L);
        (await db.AsMasterAsync("SELECT (phone_hash IS NULL)::text || (phone_last4 IS NULL)::text || (customer_label IS NULL)::text || (redacted_at IS NOT NULL)::text FROM marketplace.review_requests WHERE id = $1", oldUsed))
            .Should().Be("truetruetruetrue");
        (await db.AsMasterAsync("SELECT phone_last4 FROM marketplace.review_requests WHERE id = $1", newUsed)).Should().Be("2233");

        (await db.AsMasterAsync("SELECT count(*) FROM identity.phone_sign_in_challenges")).Should().Be(1L);
    }

    [Fact]
    public async Task AMessage_CanBeErased_NeverEdited()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var owner = await BusinessAsync(db);
        var person = (Guid)(await db.AsMasterAsync("SELECT id FROM people.people WHERE organization_id = $1", owner.OrganizationId))!;
        var inquiry = await InquiryAsync(db, owner.OrganizationId, null, person, "now()", "new");
        var message = await MessageAsync(db, owner.OrganizationId, inquiry, "customer", "שלום", null, "now()");

        var edit = () => db.AsMasterAsync("UPDATE marketplace.inquiry_messages SET body = 'אחר' WHERE id = $1", message);
        await edit.Should().ThrowAsync<Npgsql.PostgresException>();
        var halfErase = () => db.AsMasterAsync("UPDATE marketplace.inquiry_messages SET erased_at = now() WHERE id = $1", message);
        await halfErase.Should().ThrowAsync<Npgsql.PostgresException>("an erased message keeps no words");

        await db.AsMasterAsync("UPDATE marketplace.inquiry_messages SET body = NULL, erased_at = now() WHERE id = $1", message);
        (await db.AsMasterAsync("SELECT body IS NULL AND erased_at IS NOT NULL FROM marketplace.inquiry_messages WHERE id = $1", message)).Should().Be(true);
    }

    private static async Task<Guid> InquiryAsync(MigratedDatabase db, Guid org, Guid? customer, Guid person, string at, string status)
    {
        var id = Guid.CreateVersion7();
        await db.AsMasterAsync(
            $"""
            INSERT INTO marketplace.inquiries (organization_id, id, customer_account_id, customer_person_id, trade_id, city_id, description, urgency,
                neighbourhood, preferred_time, status, last_message_at, customer_read_at, created_at, updated_at)
            VALUES ($1, $2, $3, $4, '{AirConditioning}', '{Raanana}', 'המזגן בסלון מטפטף מים', 'this_week', 'מרכז', 'בוקר', '{status}', {at}, {at}, {at}, {at})
            """,
            org, id, customer, person);
        return id;
    }

    private static async Task<Guid> MessageAsync(MigratedDatabase db, Guid org, Guid inquiry, string author, string? body, Guid? media, string at)
    {
        var id = Guid.CreateVersion7();
        await db.AsMasterAsync(
            $"INSERT INTO marketplace.inquiry_messages (organization_id, inquiry_id, id, author, body, media_id, created_at) VALUES ($1, $2, $3, '{author}', $4, $5, {at})",
            org, inquiry, id, body, media);
        return id;
    }

    private static async Task<Guid> LinkAsync(MigratedDatabase db, Guid org, string? usedAt, string expiresAt)
    {
        var id = Guid.CreateVersion7();
        var token = new byte[32];
        Random.Shared.NextBytes(token);
        await db.AsMasterAsync(
            $"""
            INSERT INTO marketplace.review_requests (organization_id, id, source, token_hash, phone_hash, phone_last4, customer_label, sent_at, expires_at, used_at)
            VALUES ($1, $2, 'review_request', $3, $3, '2233', 'דנה מהקומה השלישית', now() - interval '300 days', {expiresAt}, {usedAt ?? "NULL"})
            """,
            org, id, token);
        return id;
    }

    private static Task<object?> ChallengeAsync(MigratedDatabase db, string at) =>
        db.AsMasterAsync(
            $"""
            INSERT INTO identity.phone_sign_in_challenges (id, phone_e164, purpose, code_hash, channel, created_at, expires_at, max_attempts)
            VALUES ($1, '+972501112233', 'sign_in', $2, 'whatsapp', {at}, {at} + interval '5 minutes', 5)
            """,
            Guid.CreateVersion7(), new byte[32]);

    private static async Task<TenantContext> BusinessAsync(MigratedDatabase db)
    {
        var id = Guid.CreateVersion7();
        await db.AsMasterAsync(
            "INSERT INTO identity.user_accounts (id, status, email, email_verified, identity_synced_at, created_at, updated_at) VALUES ($1, 'active', 'owner@example.com', true, now(), now(), now())",
            id);
        var studio = await new OrganizationService(db).CreateAsync(new AccountSnapshot(id, AccountStatus.Active, true), new NewOrganization("Main", "business-main", null, null), "c", CancellationToken.None);
        await db.AsMasterAsync("INSERT INTO marketplace.businesses (organization_id, created_at, updated_at) VALUES ($1, now(), now()) ON CONFLICT DO NOTHING", studio.Id);
        var membership = (await new MembershipDirectory(db).FindAsync(id, studio.Id, CancellationToken.None))!;
        return new TenantContext(studio.Id, id, membership.MembershipId, MembershipRole.Owner, OrganizationStatus.Active, "test");
    }
}
