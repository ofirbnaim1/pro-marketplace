using FluentAssertions;
using Npgsql;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Identity.Infrastructure;
using ProMarket.Platform.Modules.Organizations.Application;
using ProMarket.Platform.Modules.Organizations.Infrastructure;
using ProMarket.Platform.Modules.PlatformAdmin;
using Xunit;

namespace ProMarket.IntegrationTests.DatabaseMigrator;

/// <summary>
/// The operator removes a suspended studio (docs/32 section 10, A-3) on PostgreSQL 18 as `promarket_platform`. The main
/// test walks the schema catalog twice: before the delete, every table with an `organization_id` must hold a row of
/// the studio (so a table added later fails here until its seed is added), and after it none may. Fictional data only.
/// </summary>
public sealed class OrganizationRemovalTests(PostgresFixture postgres) : IClassFixture<PostgresFixture>
{
    private static readonly OperatorContext Operator = new(Guid.CreateVersion7(), "operator@example.com", "test");

    [Fact]
    public async Task RemovingASuspendedStudio_LeavesNoRowOfItAnywhere_AndKeepsOneAuditRow()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var studio = await StudioAsync(db, "gone");
        var neighbour = await StudioAsync(db, "stays");
        await SeedEveryTenantTableAsync(db, studio);
        await SeedEveryTenantTableAsync(db, neighbour);
        await SuspendAsync(db, studio);

        (await TenantTablesWithoutRowsAsync(db, studio.OrganizationId)).Should().BeEmpty("the seed must cover every tenant table");
        var neighbourRows = await RowsOfAsync(db, neighbour.OrganizationId);

        await new PlatformService(db).DeleteOrganizationAsync(Operator, studio.OrganizationId, " e2e-gone ", 0, CancellationToken.None);

        (await RowsOfAsync(db, studio.OrganizationId)).Should().Be(0);
        (await db.AsMasterAsync("SELECT count(*) FROM organizations.organizations WHERE id = $1", studio.OrganizationId)).Should().Be(0L);
        (await db.AsMasterAsync("SELECT count(*) FROM authz.role_permissions p WHERE NOT EXISTS (SELECT 1 FROM authz.roles r WHERE r.id = p.role_id)")).Should().Be(0L);
        (await RowsOfAsync(db, neighbour.OrganizationId)).Should().Be(neighbourRows, "another studio loses nothing");
        (await db.AsMasterAsync(
            "SELECT action || ':' || coalesce(organization_id::text, '-') || ':' || (data->>'name') FROM audit.audit_events WHERE target_id = $1",
            studio.OrganizationId)).Should().Be("platform.organization.deleted:-:e2e-gone");
    }

    [Fact]
    public async Task AnActiveStudio_Is409_AndTheFunctionRefusesItToo()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var studio = await StudioAsync(db, "active");

        var delete = () => new PlatformService(db).DeleteOrganizationAsync(Operator, studio.OrganizationId, "e2e-active", 0, CancellationToken.None);

        (await delete.Should().ThrowAsync<DomainRuleViolationException>()).Which.Code.Should().Be("organization.not_suspended");
        var direct = () => db.AsMasterAsync("SELECT platform_admin.delete_organization($1)", studio.OrganizationId);
        (await direct.Should().ThrowAsync<PostgresException>()).Which.SqlState.Should().Be("55000");
    }

    [Fact]
    public async Task AStudioSuspendedTooRecently_Is409_WithWhenItCanGo()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var studio = await StudioAsync(db, "recent");
        await SuspendAsync(db, studio);

        var delete = () => new PlatformService(db).DeleteOrganizationAsync(Operator, studio.OrganizationId, "e2e-recent", 30, CancellationToken.None);

        var refused = (await delete.Should().ThrowAsync<DomainRuleViolationException>()).Which;
        refused.Code.Should().Be("organization.suspended_too_recently");
        ((DateTimeOffset)refused.Extensions!["deletableFrom"]!).Should().BeCloseTo(DateTimeOffset.UtcNow.AddDays(30), TimeSpan.FromMinutes(5));
    }

    [Fact]
    public async Task AWrongName_Is400_AndNothingIsDeleted()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var studio = await StudioAsync(db, "named");
        await SuspendAsync(db, studio);

        var delete = () => new PlatformService(db).DeleteOrganizationAsync(Operator, studio.OrganizationId, "e2e-other", 0, CancellationToken.None);

        (await delete.Should().ThrowAsync<DomainRuleViolationException>()).Which.Code.Should().Be("organization.name_mismatch");
        (await db.AsMasterAsync("SELECT count(*) FROM organizations.organizations WHERE id = $1", studio.OrganizationId)).Should().Be(1L);
    }

    [Fact]
    public async Task ThePlatformRole_CannotDeleteAnyTenantRowItself()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var studio = await StudioAsync(db, "guarded");
        await using var connection = new NpgsqlConnection(db.ConnectionString(ProMarket.Platform.BuildingBlocks.Persistence.DatabaseRole.Platform));
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand($"DELETE FROM people.people WHERE organization_id = '{studio.OrganizationId}'", connection);

        var delete = () => command.ExecuteNonQueryAsync();

        (await delete.Should().ThrowAsync<PostgresException>()).Which.SqlState.Should().Be("42501");
    }

    private static async Task<TenantContext> StudioAsync(MigratedDatabase db, string name)
    {
        var owner = Guid.CreateVersion7();
        await db.AsMasterAsync(
            "INSERT INTO identity.user_accounts (id, status, email, email_verified, identity_synced_at, created_at, updated_at) VALUES ($1, 'active', $2, true, now(), now(), now())",
            owner, $"e2e-{name}-owner@example.com");
        var organization = await new OrganizationService(db).CreateAsync(new AccountSnapshot(owner, AccountStatus.Active, true), new NewOrganization($"e2e-{name}", $"e2e-{name}", null, null), "c", CancellationToken.None);
        var membership = (await new MembershipDirectory(db).FindAsync(owner, organization.Id, CancellationToken.None))!;
        return new TenantContext(organization.Id, owner, membership.MembershipId, MembershipRole.Owner, OrganizationStatus.Active, "test");
    }

    private static async Task SuspendAsync(MigratedDatabase db, TenantContext studio) =>
        await new PlatformService(db).SetStatusAsync(Operator, studio.OrganizationId, OrganizationStatus.Suspended, "e2e cleanup run", CancellationToken.None);

    /// <summary>One row of the studio in every tenant table the studio's creation did not fill already.</summary>
    private static async Task SeedEveryTenantTableAsync(MigratedDatabase db, TenantContext studio)
    {
        await new InvitationService(db, new AccountProfiles(db), new AttemptLimiter(db)).CreateAsync(studio, $"e2e-{studio.OrganizationId:N}@example.com", MembershipRole.Client, CancellationToken.None);
        await db.AsMasterAsync(
            """
            DO $seed$
            DECLARE
                org uuid := '__ORG__';
                owner_membership uuid := '__MEMBERSHIP__';
                person uuid := gen_random_uuid();
                other_person uuid := gen_random_uuid();
                custom_role uuid := gen_random_uuid();
                review_request uuid := gen_random_uuid();
                review uuid := gen_random_uuid();
                request uuid := gen_random_uuid();
                admin_account uuid := gen_random_uuid();
                admin_membership uuid := gen_random_uuid();
                tag uuid := gen_random_uuid();
                picture uuid := gen_random_uuid();
                inquiry uuid := gen_random_uuid();
                complaint uuid := gen_random_uuid();
                subscription uuid;
            BEGIN
                INSERT INTO people.people (organization_id, id, display_name, status, source, created_at, updated_at) VALUES
                    (org, person, 'מתאמנת לדוגמה', 'active', 'staff_created', now(), now()),
                    (org, other_person, 'אפוטרופוס לדוגמה', 'active', 'staff_created', now(), now());
                INSERT INTO authz.roles (id, organization_id, key, display_name, is_system, created_at, updated_at) VALUES (custom_role, org, 'front_desk', 'קבלה', false, now(), now());
                INSERT INTO authz.role_permissions (role_id, permission_key) VALUES (custom_role, 'people.view');
                INSERT INTO people.contact_points (organization_id, id, person_id, type, value, is_primary, verified, created_at, updated_at) VALUES (org, gen_random_uuid(), person, 'email', 'e2e-person@example.com', true, false, now(), now());
                INSERT INTO people.consents (organization_id, id, person_id, purpose, channel, state, method, text_version, occurred_at) VALUES (org, gen_random_uuid(), person, 'marketing', 'email', 'granted', 'self', 'v1', now());
                INSERT INTO people.person_relationships (organization_id, id, from_person_id, to_person_id, type, created_at) VALUES (org, gen_random_uuid(), other_person, person, 'guardian_of', now());
                INSERT INTO people.duplicate_candidates (organization_id, id, person_a_id, person_b_id, reason, status, created_at, updated_at) VALUES (org, gen_random_uuid(), least(person, other_person), greatest(person, other_person), 'email', 'open', now(), now());
                INSERT INTO people.tags (organization_id, id, name, color, created_at, updated_at) VALUES (org, tag, 'בוקר', 1, now(), now());
                INSERT INTO people.person_tags (organization_id, person_id, tag_id, created_at) VALUES (org, person, tag, now());
                INSERT INTO people.person_notes (organization_id, id, person_id, author_membership_id, author_role, body, created_at)
                    VALUES (org, gen_random_uuid(), person, owner_membership, 'owner', 'מעדיפה שורה ראשונה', now());
                INSERT INTO identity.user_accounts (id, status, email, email_verified, identity_synced_at, created_at, updated_at) VALUES (admin_account, 'active', 'e2e-admin-' || admin_account || '@example.com', true, now(), now(), now());
                INSERT INTO organizations.memberships (organization_id, id, user_account_id, role, status, created_at, updated_at) VALUES (org, admin_membership, admin_account, 'admin', 'active', now(), now());
                INSERT INTO organizations.ownership_transfers (organization_id, id, from_membership_id, to_membership_id, status, expires_at, created_at, updated_at)
                    VALUES (org, gen_random_uuid(), owner_membership, admin_membership, 'cancelled', now(), now(), now());

                SELECT id INTO subscription FROM billing.subscriptions WHERE organization_id = org LIMIT 1;
                INSERT INTO billing.billing_accounts (organization_id, created_at, updated_at) VALUES (org, now(), now()) ON CONFLICT DO NOTHING;
                INSERT INTO billing.subscription_events (organization_id, id, subscription_id, to_state, cause, actor_type, occurred_at) VALUES (org, gen_random_uuid(), subscription, 'active', 'e2e', 'system', now());
                INSERT INTO billing.entitlement_overrides (organization_id, key, value, reason, created_by_operator, created_at) VALUES (org, 'review_requests.max', '5', 'e2e', gen_random_uuid(), now());
                INSERT INTO billing.checkout_sessions (organization_id, id, plan_version_id, provider, provider_session_ref, amount_minor, created_by, created_at, expires_at)
                    VALUES (org, gen_random_uuid(), '00000000-0000-7000-8000-0000000000b8', 'fake', 'e2e-' || org, 6900, owner_membership, now(), now());
                INSERT INTO billing.invoices (organization_id, id, subscription_id, plan_version_id, kind, status, amount_minor, provider, created_at)
                    VALUES (org, gen_random_uuid(), subscription, '00000000-0000-7000-8000-0000000000b8', 'manual', 'paid', 6900, 'manual', now());
                INSERT INTO billing.credits (organization_id, id, reason, note, created_by_operator, created_at) VALUES (org, gen_random_uuid(), 'operator', 'e2e', gen_random_uuid(), now());

                INSERT INTO media.media_objects (organization_id, id, purpose, owner_id, status, content_type, declared_bytes, created_by, created_at, updated_at) VALUES (org, gen_random_uuid(), 'avatar', person, 'ready', 'image/png', 100, owner_membership, now(), now());
                INSERT INTO organizations.brands (organization_id, app_name, accent_id, updated_at) VALUES (org, 'סטודיו', 'ocean', now());

                INSERT INTO notifications.inbox_items (organization_id, id, person_id, kind, created_at) VALUES (org, gen_random_uuid(), person, 'booking.confirmed', now());
                INSERT INTO notifications.templates (organization_id, id, kind, locale, channel, version, body, status, created_at) VALUES (org, gen_random_uuid(), 'booking.confirmed', 'he', 'inbox', 1, 'נרשמת', 'active', now());
                INSERT INTO notifications.studio_settings (organization_id, updated_at) VALUES (org, now()) ON CONFLICT DO NOTHING;
                INSERT INTO notifications.preferences (organization_id, person_id, "group", channel, enabled, updated_at) VALUES (org, person, 'bookings', 'push', false, now());
                INSERT INTO notifications.quiet_hours (organization_id, person_id, starts_local, ends_local, updated_at) VALUES (org, person, '22:00', '07:00', now());
                INSERT INTO notifications.reminder_switches (organization_id, person_id, reminder, enabled, updated_at) VALUES (org, person, 'class_soon', false, now());
                INSERT INTO notifications.preference_versions (organization_id, person_id, updated_at) VALUES (org, person, now());
                INSERT INTO notifications.push_subscriptions (organization_id, id, person_id, endpoint, p256dh, auth, device_label, created_at) VALUES (org, gen_random_uuid(), person, 'https://push.example.com/e2e', 'k', 'a', 'טלפון', now());
                INSERT INTO notifications.requests (organization_id, id, kind, person_id, subject_type, subject_id, dedupe_key, created_at) VALUES (org, request, 'booking.confirmed', person, 'person', person, 'e2e-' || request, now());
                INSERT INTO notifications.deliveries (organization_id, id, request_id, channel, status, created_at, updated_at) VALUES (org, gen_random_uuid(), request, 'inbox', 'queued', now(), now());
                INSERT INTO notifications.whatsapp_messages (organization_id, delivery_id, template, status, created_at, status_at) VALUES (org, gen_random_uuid(), 'promarket_inquiry_new', 'sent', now(), now());
                INSERT INTO notifications.announcements (organization_id, id, sent_by, subject, body, recipients, created_at) VALUES (org, gen_random_uuid(), owner_membership, 'הודעה', 'תוכן לדוגמה', 1, now());
                INSERT INTO organizations.public_pages (organization_id, enabled, updated_at, updated_by) VALUES (org, true, now(), owner_membership);
                INSERT INTO marketing.links (organization_id, id, code, channel, template, target_kind, created_by, created_at) VALUES (org, gen_random_uuid(), 'abc123', 'story', 'week', 'schedule', owner_membership, now());
                INSERT INTO marketing.links (organization_id, id, code, channel, target_kind, created_by, created_at) VALUES (org, gen_random_uuid(), 'abc124', 'story', 'prices', owner_membership, now());
                INSERT INTO media.media_objects (organization_id, id, purpose, owner_id, status, content_type, declared_bytes, created_by, created_at, updated_at) VALUES (org, picture, 'studio_cover', org, 'ready', 'image/webp', 100, owner_membership, now(), now());
                INSERT INTO marketplace.businesses (organization_id, about, created_at, updated_at) VALUES (org, 'מיזוג ותיקונים', now(), now());
                INSERT INTO marketplace.business_trades (organization_id, trade_id) VALUES (org, '00000000-0000-7000-8000-00000000c001');
                INSERT INTO marketplace.business_cities (organization_id, city_id) VALUES (org, '00000000-0000-7000-8000-00000000d001');
                INSERT INTO marketplace.price_lines (organization_id, id, label, price_from_ils, position) VALUES (org, gen_random_uuid(), 'ביקור טכנאי', 250, 0);
                INSERT INTO marketplace.business_pictures (organization_id, media_id, position) VALUES (org, picture, 0);
                INSERT INTO marketplace.directory_entries (organization_id, slug, display_name, verified, rank_score, listed_since, updated_at) VALUES (org, 'gone-' || org::text, 'מיזוג', true, 0.5, now(), now());
                INSERT INTO marketplace.directory_trade_city (organization_id, trade_id, city_id) VALUES (org, '00000000-0000-7000-8000-00000000c001', '00000000-0000-7000-8000-00000000d001');
                INSERT INTO marketplace.review_requests (organization_id, id, source, token_hash, phone_hash, phone_last4, sent_at, expires_at)
                    VALUES (org, review_request, 'review_request', decode(md5(org::text), 'hex'), '\x01', '1234', now(), now() + interval '30 days');
                INSERT INTO marketplace.reviews (organization_id, id, reviewer_name, source, request_id, score_quality, score_price, score_time, score_attitude, created_at, created_on, updated_at)
                    VALUES (org, review, 'דנה כ׳', 'review_request', review_request, 5, 4, 5, 5, now(), current_date, now());
                INSERT INTO marketplace.review_reports (organization_id, id, review_id, reason, reported_by, created_at) VALUES (org, gen_random_uuid(), review, 'abuse', 'business', now());
                INSERT INTO marketplace.inquiries (organization_id, id, customer_person_id, trade_id, city_id, description, urgency, last_message_at, customer_read_at, created_at, updated_at)
                VALUES (org, inquiry, person, '00000000-0000-7000-8000-00000000c001', '00000000-0000-7000-8000-00000000d001', 'המזגן מטפטף מים', 'today', now(), now(), now(), now());
                INSERT INTO marketplace.inquiry_messages (organization_id, inquiry_id, id, author, body, created_at) VALUES (org, inquiry, gen_random_uuid(), 'customer', 'המזגן מטפטף מים', now());
                INSERT INTO marketplace.complaints (organization_id, id, inquiry_id, trade_id, category, description, business_due_at, decision_due_at, created_at, updated_at)
                    VALUES (org, complaint, inquiry, '00000000-0000-7000-8000-00000000c001', 'no_show', 'הטכנאי לא הגיע בזמן שנקבע', now(), now(), now(), now());
                INSERT INTO marketplace.complaint_photos (organization_id, complaint_id, media_id, position) VALUES (org, complaint, picture, 0);
                INSERT INTO marketplace.business_licences (organization_id, id, trade_id, licence_type, number_enc, key_version, holder_name, expires_on, status, submitted_at, created_at, updated_at)
                    VALUES (org, gen_random_uuid(), '00000000-0000-7000-8000-00000000c003', 'רישיון חשמלאי', '\x01', 1, 'דנה כהן', current_date + 365, 'pending', now(), now(), now());
            END
            $seed$;
            """.Replace("__ORG__", studio.OrganizationId.ToString(), StringComparison.Ordinal).Replace("__MEMBERSHIP__", studio.MembershipId.ToString(), StringComparison.Ordinal));
    }

    /// <summary>Every base table with an `organization_id` column, from the catalog.</summary>
    private static async Task<List<string>> TenantTablesAsync(MigratedDatabase db)
    {
        var tables = new List<string>();
        await using var connection = new NpgsqlConnection(db.ConnectionString(ProMarket.Platform.BuildingBlocks.Persistence.DatabaseRole.Platform));
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(
            """
            SELECT format('%I.%I', n.nspname, c.relname)
            FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
            JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'organization_id' AND NOT a.attisdropped
            WHERE c.relkind IN ('r', 'p') AND n.nspname NOT IN ('pg_catalog', 'information_schema')
            ORDER BY 1
            """,
            connection);
        await using var reader = await command.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
            tables.Add(reader.GetString(0));
        }

        return tables;
    }

    private static async Task<List<string>> TenantTablesWithoutRowsAsync(MigratedDatabase db, Guid organizationId)
    {
        var empty = new List<string>();
        foreach (var table in await TenantTablesAsync(db))
        {
            if ((long)(await db.AsMasterAsync($"SELECT count(*) FROM {table} WHERE organization_id = $1", organizationId))! == 0)
            {
                empty.Add(table);
            }
        }

        return empty;
    }

    private static async Task<long> RowsOfAsync(MigratedDatabase db, Guid organizationId)
    {
        long rows = 0;
        foreach (var table in await TenantTablesAsync(db))
        {
            rows += (long)(await db.AsMasterAsync($"SELECT count(*) FROM {table} WHERE organization_id = $1", organizationId))!;
        }

        return rows;
    }
}
