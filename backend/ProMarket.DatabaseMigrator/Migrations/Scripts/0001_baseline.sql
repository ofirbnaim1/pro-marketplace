-- ProMarket baseline (docs/57 task SR-6, 2026-12-24).
--
-- Replaces Tempo's migrations 0001 to 0045: the platform schemas (identity, organizations, people without health,
-- billing, notifications, media, marketing links, audit, platform_admin, authz) and the marketplace schema of M-1,
-- without the studio vertical (no scheduling schema, buddies, check-in, health declarations, session messages,
-- referral rewards, staff profiles, product-linked public page fields or studio permissions). Safe because no
-- ProMarket database existed before it.
--
-- Generated: Tempo's 0001 to 0045 applied to an empty database, the studio objects dropped, then
-- `pg_dump --schema-only --no-owner` of the kept schemas with the runtime roles written as $app_role$ and
-- $platform_role$ (DbUp variables, see MigrationRunner). The migrator role owns every object; the `platform` schema
-- and its journal come from BootstrapRoles and MigrationJournal. Tenant tables keep row-level security on
-- current_setting('app.organization_id'). New changes go in new numbered scripts; never edit this one once a database
-- has applied it.

-- SQL function bodies name tables created further down, as in pg_dump's own output; back on at the end.
SET LOCAL check_function_bodies = false;

CREATE SCHEMA audit;

CREATE SCHEMA authz;

CREATE SCHEMA billing;

CREATE SCHEMA identity;

CREATE SCHEMA marketing;

CREATE SCHEMA marketplace;

CREATE SCHEMA media;

CREATE SCHEMA notifications;

CREATE SCHEMA organizations;

CREATE SCHEMA people;

CREATE SCHEMA platform_admin;

CREATE FUNCTION authz.role_assignment_in_scope() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
DECLARE
    role_organization uuid;
BEGIN
    SELECT r.organization_id INTO role_organization FROM authz.roles r WHERE r.id = NEW.role_id;
    IF role_organization IS NOT NULL AND role_organization <> NEW.organization_id THEN
        RAISE EXCEPTION 'a role assignment must use a system role or a role of its own studio'
            USING ERRCODE = 'check_violation', CONSTRAINT = 'role_assignments_role_in_scope';
    END IF;
    RETURN NEW;
END
$$;

CREATE FUNCTION identity.find_account_by_external_identity(issuer text, subject text) RETURNS TABLE(id uuid, email text, email_verified boolean, display_name text, locale text, status text, mfa_enabled boolean, identity_synced_at timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
    SELECT a.id, a.email, a.email_verified, a.display_name, a.locale, a.status, a.mfa_enabled, a.identity_synced_at
    FROM identity.external_identities e
    JOIN identity.user_accounts a ON a.id = e.user_account_id
    WHERE e.issuer = find_account_by_external_identity.issuer
      AND e.subject = find_account_by_external_identity.subject
$$;

CREATE FUNCTION identity.find_account_profiles(ids uuid[]) RETURNS TABLE(id uuid, email text, display_name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
    SELECT a.id,
           CASE
               WHEN a.id = nullif(current_setting('app.user_account_id', true), '')::uuid
                 OR EXISTS (
                     SELECT 1
                     FROM organizations.memberships m
                     WHERE m.organization_id = nullif(current_setting('app.organization_id', true), '')::uuid
                       AND m.user_account_id = a.id
                       AND m.status IN ('invited', 'active')
                 )
               THEN a.email
           END AS email,
           a.display_name
    FROM identity.user_accounts a
    WHERE a.id = ANY (find_account_profiles.ids)
      AND (
          a.id = nullif(current_setting('app.user_account_id', true), '')::uuid
          OR EXISTS (
              SELECT 1
              FROM organizations.memberships m
              WHERE m.organization_id = nullif(current_setting('app.organization_id', true), '')::uuid
                AND m.user_account_id = a.id
          )
      )
$$;

CREATE TABLE organizations.invitations (
    organization_id uuid NOT NULL,
    id uuid NOT NULL,
    email text NOT NULL,
    role text NOT NULL,
    token_hash bytea NOT NULL,
    status text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    invited_by_membership_id uuid NOT NULL,
    accepted_membership_id uuid,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    person_id uuid,
    CONSTRAINT invitations_role_check CHECK ((role = ANY (ARRAY['admin'::text, 'staff'::text, 'client'::text]))),
    CONSTRAINT invitations_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text, 'revoked'::text])))
);

CREATE FUNCTION organizations.find_invitation_by_token_hash(token_hash bytea) RETURNS SETOF organizations.invitations
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
    SELECT i.* FROM organizations.invitations i WHERE i.token_hash = find_invitation_by_token_hash.token_hash
$$;

CREATE FUNCTION organizations.find_organization_by_join_code_hash(join_code_hash bytea) RETURNS TABLE(id uuid, slug text, display_name text, status text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
    SELECT o.id, o.slug, o.display_name, o.status
    FROM organizations.organizations o
    WHERE o.join_code_hash = find_organization_by_join_code_hash.join_code_hash
$$;

CREATE FUNCTION platform_admin.delete_organization(target uuid) RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
DECLARE
    remaining text[];
    tenant_table text;
    progressed boolean;
    removed bigint;
    total bigint := 0;
BEGIN
    PERFORM 1 FROM organizations.organizations WHERE id = target AND status = 'suspended' FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'organization % is not suspended', target USING ERRCODE = 'object_not_in_prerequisite_state';
    END IF;

    -- The one tenant table without its own organization_id: the permissions of the studio's custom roles.
    DELETE FROM authz.role_permissions p USING authz.roles r WHERE r.id = p.role_id AND r.organization_id = target;
    GET DIAGNOSTICS removed = ROW_COUNT;
    total := total + removed;

    SELECT array_agg(format('%I.%I', n.nspname, c.relname) ORDER BY n.nspname, c.relname)
    INTO remaining
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'organization_id' AND NOT a.attisdropped
    WHERE c.relkind IN ('r', 'p') AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%';

    WHILE coalesce(cardinality(remaining), 0) > 0 LOOP
        progressed := false;
        FOREACH tenant_table IN ARRAY remaining LOOP
            BEGIN
                EXECUTE format('DELETE FROM %s WHERE organization_id = $1', tenant_table) USING target;
                GET DIAGNOSTICS removed = ROW_COUNT;
                total := total + removed;
                remaining := array_remove(remaining, tenant_table);
                progressed := true;
            EXCEPTION WHEN foreign_key_violation THEN
                -- Rows of another tenant table still point here; try again on the next pass.
                NULL;
            END;
        END LOOP;
        IF NOT progressed THEN
            RAISE EXCEPTION 'no delete order for %', remaining USING ERRCODE = 'foreign_key_violation';
        END IF;
    END LOOP;

    DELETE FROM organizations.organizations WHERE id = target;
    RETURN total + 1;
END
$$;

CREATE TABLE audit.audit_events (
    id uuid NOT NULL,
    organization_id uuid,
    occurred_at timestamp with time zone NOT NULL,
    actor_type text NOT NULL,
    actor_id uuid,
    action text NOT NULL,
    target_type text NOT NULL,
    target_id uuid,
    correlation_id text NOT NULL,
    data jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT audit_events_actor_type_check CHECK ((actor_type = ANY (ARRAY['user'::text, 'operator'::text, 'system'::text])))
);

CREATE TABLE authz.role_assignments (
    organization_id uuid NOT NULL,
    id uuid NOT NULL,
    membership_id uuid NOT NULL,
    role_id uuid NOT NULL,
    scope_type text DEFAULT 'organization'::text NOT NULL,
    scope_id uuid,
    status text NOT NULL,
    granted_by uuid,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    CONSTRAINT role_assignments_scope_type_check CHECK ((scope_type = 'organization'::text)),
    CONSTRAINT role_assignments_status_check CHECK ((status = ANY (ARRAY['active'::text, 'revoked'::text])))
);

CREATE TABLE authz.role_permissions (
    role_id uuid NOT NULL,
    permission_key text NOT NULL,
    CONSTRAINT role_permissions_permission_key_check CHECK ((permission_key ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'::text))
);

CREATE TABLE authz.roles (
    id uuid NOT NULL,
    organization_id uuid,
    key text NOT NULL,
    display_name text NOT NULL,
    is_system boolean NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    CONSTRAINT roles_check CHECK ((is_system = (organization_id IS NULL))),
    CONSTRAINT roles_key_check CHECK ((key ~ '^[a-z][a-z0-9_]{1,39}$'::text))
);

CREATE TABLE billing.billing_accounts (
    organization_id uuid NOT NULL,
    billing_email text,
    legal_name text,
    business_id text,
    provider text DEFAULT 'manual'::text NOT NULL,
    card_last4 text,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    CONSTRAINT billing_accounts_billing_email_check CHECK ((length(billing_email) <= 254)),
    CONSTRAINT billing_accounts_business_id_check CHECK ((business_id ~ '^[0-9]{9}$'::text)),
    CONSTRAINT billing_accounts_legal_name_check CHECK ((length(legal_name) <= 120)),
    CONSTRAINT billing_accounts_provider_check CHECK ((provider = 'manual'::text))
);

CREATE TABLE billing.entitlement_overrides (
    organization_id uuid NOT NULL,
    key text NOT NULL,
    value jsonb NOT NULL,
    reason text NOT NULL,
    ends_at timestamp with time zone,
    created_by_operator uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT entitlement_overrides_key_check CHECK ((key ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$'::text))
);

CREATE TABLE billing.plan_entitlements (
    plan_version_id uuid NOT NULL,
    key text NOT NULL,
    value jsonb NOT NULL,
    CONSTRAINT plan_entitlements_key_check CHECK ((key ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$'::text))
);

CREATE TABLE billing.plan_versions (
    id uuid NOT NULL,
    plan_id uuid NOT NULL,
    version integer NOT NULL,
    price_minor bigint NOT NULL,
    currency character(3) DEFAULT 'ILS'::bpchar NOT NULL,
    "interval" text NOT NULL,
    is_public boolean NOT NULL,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT plan_versions_interval_check CHECK (("interval" = ANY (ARRAY['month'::text, 'year'::text]))),
    CONSTRAINT plan_versions_price_minor_check CHECK ((price_minor >= 0))
);

CREATE TABLE billing.plans (
    id uuid NOT NULL,
    key text NOT NULL,
    display_name text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT plans_key_check CHECK ((key ~ '^[a-z][a-z0-9_]{1,29}$'::text))
);

CREATE TABLE billing.subscription_events (
    organization_id uuid NOT NULL,
    id uuid NOT NULL,
    subscription_id uuid NOT NULL,
    from_state text,
    to_state text NOT NULL,
    cause text NOT NULL,
    actor_type text NOT NULL,
    actor_id uuid,
    occurred_at timestamp with time zone NOT NULL,
    data jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT subscription_events_actor_type_check CHECK ((actor_type = ANY (ARRAY['system'::text, 'user'::text, 'operator'::text])))
);

CREATE TABLE billing.subscriptions (
    organization_id uuid NOT NULL,
    id uuid NOT NULL,
    plan_version_id uuid NOT NULL,
    state text NOT NULL,
    trial_ends_at timestamp with time zone,
    current_period_start timestamp with time zone,
    current_period_end timestamp with time zone,
    grace_ends_at timestamp with time zone,
    cancel_at_period_end boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    CONSTRAINT subscriptions_state_check CHECK ((state = ANY (ARRAY['trialing'::text, 'active'::text, 'past_due'::text, 'grace'::text, 'restricted'::text, 'canceled'::text])))
);

CREATE TABLE identity.external_identities (
    id uuid NOT NULL,
    user_account_id uuid NOT NULL,
    issuer text NOT NULL,
    subject text NOT NULL,
    created_at timestamp with time zone NOT NULL
);

CREATE TABLE identity.join_attempts (
    user_account_id uuid NOT NULL,
    attempted_at timestamp with time zone NOT NULL
);

CREATE TABLE identity.rate_counters (
    bucket text NOT NULL,
    client_key bytea NOT NULL,
    window_start timestamp with time zone NOT NULL,
    hits integer NOT NULL,
    CONSTRAINT rate_counters_bucket_check CHECK ((bucket ~ '^[a-z][a-z_.]{0,39}$'::text)),
    CONSTRAINT rate_counters_client_key_check CHECK ((length(client_key) = 32)),
    CONSTRAINT rate_counters_hits_check CHECK ((hits > 0))
);

CREATE TABLE identity.user_accounts (
    id uuid NOT NULL,
    status text NOT NULL,
    email text NOT NULL,
    email_verified boolean NOT NULL,
    display_name text,
    locale text DEFAULT 'he-IL'::text NOT NULL,
    identity_synced_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    mfa_enabled boolean DEFAULT false NOT NULL,
    CONSTRAINT user_accounts_status_check CHECK ((status = ANY (ARRAY['active'::text, 'disabled'::text])))
);

CREATE TABLE marketing.links (
    organization_id uuid NOT NULL,
    id uuid NOT NULL,
    code text NOT NULL,
    channel text NOT NULL,
    template text,
    created_by uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    target_kind text DEFAULT 'schedule'::text NOT NULL,
    show_name boolean DEFAULT true NOT NULL,
    CONSTRAINT links_channel_check CHECK ((channel = ANY (ARRAY['story'::text, 'whatsapp'::text, 'bio'::text, 'poster'::text, 'member_card'::text, 'referral'::text, 'other'::text]))),
    CONSTRAINT links_code_check CHECK ((code ~ '^[a-z0-9]{6,10}$'::text)),
    CONSTRAINT links_target_kind_check CHECK ((target_kind = ANY (ARRAY['schedule'::text, 'prices'::text]))),
    CONSTRAINT links_template_check CHECK ((template ~ '^[a-z_]{1,32}$'::text))
);

CREATE TABLE marketplace.business_cities (
    organization_id uuid NOT NULL,
    city_id uuid NOT NULL
);

CREATE TABLE marketplace.business_pictures (
    organization_id uuid NOT NULL,
    media_id uuid NOT NULL,
    "position" smallint NOT NULL,
    caption text,
    CONSTRAINT business_pictures_caption_check CHECK (((length(caption) >= 1) AND (length(caption) <= 120)))
);

CREATE TABLE marketplace.business_trades (
    organization_id uuid NOT NULL,
    trade_id uuid NOT NULL
);

CREATE TABLE marketplace.businesses (
    organization_id uuid NOT NULL,
    about text,
    years_in_business smallint,
    verification_status text DEFAULT 'pending'::text NOT NULL,
    listed boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    CONSTRAINT businesses_about_check CHECK (((length(about) >= 1) AND (length(about) <= 1500))),
    CONSTRAINT businesses_verification_status_check CHECK ((verification_status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'suspended'::text]))),
    CONSTRAINT businesses_years_in_business_check CHECK (((years_in_business >= 0) AND (years_in_business <= 80)))
);

CREATE TABLE marketplace.cities (
    id uuid NOT NULL,
    slug text NOT NULL,
    name_he text NOT NULL,
    area_slug text NOT NULL,
    active boolean DEFAULT true NOT NULL,
    "position" smallint NOT NULL,
    CONSTRAINT cities_area_slug_check CHECK ((area_slug ~ '^[a-z][a-z0-9-]{0,38}[a-z0-9]$'::text)),
    CONSTRAINT cities_name_he_check CHECK (((length(name_he) >= 1) AND (length(name_he) <= 40))),
    CONSTRAINT cities_slug_check CHECK ((slug ~ '^[a-z][a-z0-9-]{0,38}[a-z0-9]$'::text))
);

CREATE TABLE marketplace.price_lines (
    organization_id uuid NOT NULL,
    id uuid NOT NULL,
    label text NOT NULL,
    price_from_ils integer,
    price_to_ils integer,
    "position" smallint NOT NULL,
    CONSTRAINT price_lines_check CHECK (((price_from_ils IS NULL) OR (price_to_ils IS NULL) OR (price_from_ils <= price_to_ils))),
    CONSTRAINT price_lines_label_check CHECK (((length(label) >= 1) AND (length(label) <= 80))),
    CONSTRAINT price_lines_price_from_ils_check CHECK (((price_from_ils >= 0) AND (price_from_ils <= 1000000))),
    CONSTRAINT price_lines_price_to_ils_check CHECK (((price_to_ils >= 0) AND (price_to_ils <= 1000000)))
);

CREATE TABLE marketplace.trades (
    id uuid NOT NULL,
    slug text NOT NULL,
    name_he text NOT NULL,
    licensed boolean DEFAULT false NOT NULL,
    active boolean DEFAULT true NOT NULL,
    "position" smallint NOT NULL,
    CONSTRAINT trades_name_he_check CHECK (((length(name_he) >= 1) AND (length(name_he) <= 40))),
    CONSTRAINT trades_slug_check CHECK ((slug ~ '^[a-z][a-z0-9-]{0,38}[a-z0-9]$'::text))
);

CREATE TABLE media.media_objects (
    organization_id uuid NOT NULL,
    id uuid NOT NULL,
    purpose text NOT NULL,
    owner_id uuid NOT NULL,
    status text NOT NULL,
    content_type text NOT NULL,
    declared_bytes integer NOT NULL,
    width integer,
    height integer,
    bytes integer,
    created_by uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT media_objects_declared_bytes_check CHECK (((declared_bytes >= 1) AND (declared_bytes <= 8388608))),
    CONSTRAINT media_objects_purpose_check CHECK ((purpose = ANY (ARRAY['studio_cover'::text, 'avatar'::text, 'studio_logo'::text, 'studio_icon'::text]))),
    CONSTRAINT media_objects_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'ready'::text, 'rejected'::text, 'deleted'::text])))
);

CREATE TABLE notifications.announcements (
    organization_id uuid NOT NULL,
    id uuid NOT NULL,
    sent_by uuid NOT NULL,
    subject text NOT NULL,
    body text NOT NULL,
    recipients integer NOT NULL,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT announcements_body_check CHECK (((length(body) >= 1) AND (length(body) <= 1000))),
    CONSTRAINT announcements_recipients_check CHECK (((recipients >= 0) AND (recipients <= 500))),
    CONSTRAINT announcements_subject_check CHECK (((length(subject) >= 1) AND (length(subject) <= 80)))
);

CREATE TABLE notifications.deliveries (
    organization_id uuid NOT NULL,
    id uuid NOT NULL,
    request_id uuid NOT NULL,
    channel text NOT NULL,
    status text NOT NULL,
    skip_reason text,
    attempts integer DEFAULT 0 NOT NULL,
    next_attempt_at timestamp with time zone,
    provider_message_id text,
    last_error_code text,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT deliveries_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT deliveries_channel_check CHECK ((channel = ANY (ARRAY['inbox'::text, 'email'::text, 'push'::text, 'sms'::text, 'whatsapp'::text]))),
    CONSTRAINT deliveries_check CHECK (((status = 'skipped'::text) = (skip_reason IS NOT NULL))),
    CONSTRAINT deliveries_last_error_code_check CHECK ((length(last_error_code) <= 60)),
    CONSTRAINT deliveries_provider_message_id_check CHECK ((length(provider_message_id) <= 200)),
    CONSTRAINT deliveries_skip_reason_check CHECK ((skip_reason = ANY (ARRAY['preference_off'::text, 'quiet_hours'::text, 'no_subscription'::text, 'undeliverable'::text, 'no_consent'::text, 'channel_unavailable'::text]))),
    CONSTRAINT deliveries_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'sending'::text, 'accepted'::text, 'delivered'::text, 'failed'::text, 'retry_scheduled'::text, 'dead'::text, 'skipped'::text])))
);

CREATE TABLE notifications.inbox_items (
    organization_id uuid NOT NULL,
    id uuid NOT NULL,
    person_id uuid NOT NULL,
    kind text NOT NULL,
    data jsonb DEFAULT '{}'::jsonb NOT NULL,
    read_at timestamp with time zone,
    created_at timestamp with time zone NOT NULL,
    request_id uuid,
    title text,
    body text,
    CONSTRAINT inbox_items_body_check CHECK ((length(body) <= 8000)),
    CONSTRAINT inbox_items_kind_check CHECK ((kind ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'::text)),
    CONSTRAINT inbox_items_title_check CHECK ((length(title) <= 400))
);

CREATE TABLE notifications.preference_versions (
    organization_id uuid NOT NULL,
    person_id uuid NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    updated_at timestamp with time zone NOT NULL
);

CREATE TABLE notifications.preferences (
    organization_id uuid NOT NULL,
    person_id uuid NOT NULL,
    "group" text NOT NULL,
    channel text NOT NULL,
    enabled boolean NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT preferences_channel_check CHECK ((channel = ANY (ARRAY['inbox'::text, 'email'::text, 'push'::text, 'sms'::text, 'whatsapp'::text]))),
    CONSTRAINT preferences_check CHECK (((channel <> 'inbox'::text) OR enabled)),
    CONSTRAINT preferences_group_check CHECK (("group" = ANY (ARRAY['bookings'::text, 'reminders'::text, 'studio'::text, 'celebrations'::text])))
);

CREATE TABLE notifications.push_subscriptions (
    organization_id uuid NOT NULL,
    id uuid NOT NULL,
    person_id uuid NOT NULL,
    endpoint text NOT NULL,
    p256dh text NOT NULL,
    auth text NOT NULL,
    device_label text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    last_success_at timestamp with time zone,
    CONSTRAINT push_subscriptions_auth_check CHECK (((length(auth) >= 1) AND (length(auth) <= 64))),
    CONSTRAINT push_subscriptions_device_label_check CHECK (((length(device_label) >= 1) AND (length(device_label) <= 60))),
    CONSTRAINT push_subscriptions_endpoint_check CHECK (((endpoint ~~ 'https://%'::text) AND (length(endpoint) <= 2048))),
    CONSTRAINT push_subscriptions_p256dh_check CHECK (((length(p256dh) >= 1) AND (length(p256dh) <= 128)))
);

CREATE TABLE notifications.quiet_hours (
    organization_id uuid NOT NULL,
    person_id uuid NOT NULL,
    starts_local time without time zone NOT NULL,
    ends_local time without time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT quiet_hours_check CHECK ((starts_local <> ends_local))
);

CREATE TABLE notifications.reminder_switches (
    organization_id uuid NOT NULL,
    person_id uuid NOT NULL,
    reminder text NOT NULL,
    enabled boolean NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT reminder_switches_reminder_check CHECK ((reminder = ANY (ARRAY['class_tomorrow'::text, 'class_soon'::text, 'pass_ending'::text, 'entries_low'::text])))
);

CREATE TABLE notifications.requests (
    organization_id uuid NOT NULL,
    id uuid NOT NULL,
    kind text NOT NULL,
    person_id uuid NOT NULL,
    subject_type text NOT NULL,
    subject_id uuid NOT NULL,
    data jsonb DEFAULT '{}'::jsonb NOT NULL,
    dedupe_key text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT requests_dedupe_key_check CHECK ((length(dedupe_key) <= 300)),
    CONSTRAINT requests_kind_check CHECK ((kind ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'::text)),
    CONSTRAINT requests_subject_type_check CHECK ((subject_type = ANY (ARRAY['announcement'::text, 'person'::text])))
);

CREATE TABLE notifications.studio_settings (
    organization_id uuid NOT NULL,
    quiet_starts_local time without time zone DEFAULT '22:00:00'::time without time zone NOT NULL,
    quiet_ends_local time without time zone DEFAULT '08:00:00'::time without time zone NOT NULL,
    class_tomorrow_enabled boolean DEFAULT true NOT NULL,
    class_tomorrow_send_at time without time zone DEFAULT '18:00:00'::time without time zone NOT NULL,
    class_soon_enabled boolean DEFAULT true NOT NULL,
    class_soon_hours_before integer DEFAULT 2 NOT NULL,
    pass_ending_enabled boolean DEFAULT true NOT NULL,
    pass_ending_days_before integer DEFAULT 7 NOT NULL,
    entries_low_enabled boolean DEFAULT true NOT NULL,
    entries_low_left integer DEFAULT 1 NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT studio_settings_check CHECK ((quiet_starts_local <> quiet_ends_local)),
    CONSTRAINT studio_settings_class_soon_hours_before_check CHECK (((class_soon_hours_before >= 1) AND (class_soon_hours_before <= 12))),
    CONSTRAINT studio_settings_entries_low_left_check CHECK (((entries_low_left >= 1) AND (entries_low_left <= 5))),
    CONSTRAINT studio_settings_pass_ending_days_before_check CHECK (((pass_ending_days_before >= 1) AND (pass_ending_days_before <= 30)))
);

CREATE TABLE notifications.templates (
    id uuid NOT NULL,
    organization_id uuid,
    kind text NOT NULL,
    locale text NOT NULL,
    channel text NOT NULL,
    version integer NOT NULL,
    subject text,
    body text NOT NULL,
    status text NOT NULL,
    created_by uuid,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT templates_body_check CHECK (((length(body) >= 1) AND (length(body) <= 4000))),
    CONSTRAINT templates_channel_check CHECK ((channel = ANY (ARRAY['inbox'::text, 'email'::text, 'push'::text, 'sms'::text, 'whatsapp'::text]))),
    CONSTRAINT templates_kind_check CHECK ((kind ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'::text)),
    CONSTRAINT templates_locale_check CHECK ((locale = ANY (ARRAY['he'::text, 'en'::text]))),
    CONSTRAINT templates_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'active'::text, 'retired'::text]))),
    CONSTRAINT templates_subject_check CHECK ((length(subject) <= 200)),
    CONSTRAINT templates_version_check CHECK ((version >= 1))
);

CREATE TABLE organizations.brands (
    organization_id uuid NOT NULL,
    app_name text NOT NULL,
    accent_id text DEFAULT 'sage'::text NOT NULL,
    logo_media_id uuid,
    icon_media_id uuid,
    icon_background text DEFAULT 'paper'::text NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT brands_accent_id_check CHECK ((accent_id = ANY (ARRAY['sage'::text, 'olive'::text, 'ocean'::text, 'plum'::text, 'rose'::text, 'terracotta'::text, 'sand'::text, 'graphite'::text]))),
    CONSTRAINT brands_app_name_check CHECK ((((char_length(app_name) >= 1) AND (char_length(app_name) <= 12)) AND (app_name = btrim(app_name)))),
    CONSTRAINT brands_icon_background_check CHECK ((icon_background = ANY (ARRAY['paper'::text, 'accent'::text])))
);

CREATE TABLE organizations.memberships (
    organization_id uuid NOT NULL,
    id uuid NOT NULL,
    user_account_id uuid,
    role text NOT NULL,
    status text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    source_link_id uuid,
    CONSTRAINT memberships_account_or_removed CHECK (((user_account_id IS NOT NULL) OR (status = 'removed'::text))),
    CONSTRAINT memberships_role_check CHECK ((role = ANY (ARRAY['owner'::text, 'admin'::text, 'staff'::text, 'client'::text]))),
    CONSTRAINT memberships_status_check CHECK ((status = ANY (ARRAY['invited'::text, 'active'::text, 'suspended'::text, 'removed'::text])))
);

CREATE TABLE organizations.organizations (
    id uuid NOT NULL,
    slug text NOT NULL,
    display_name text NOT NULL,
    status text NOT NULL,
    country_code character(2) DEFAULT 'IL'::bpchar NOT NULL,
    default_locale text DEFAULT 'he-IL'::text NOT NULL,
    time_zone text DEFAULT 'Asia/Jerusalem'::text NOT NULL,
    currency_code character(3) DEFAULT 'ILS'::bpchar NOT NULL,
    join_code_hash bytea,
    created_by_user_id uuid,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    cover_media_id uuid,
    CONSTRAINT organizations_slug_check CHECK ((slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'::text)),
    CONSTRAINT organizations_status_check CHECK ((status = ANY (ARRAY['active'::text, 'suspended'::text])))
);

CREATE TABLE organizations.ownership_transfers (
    organization_id uuid NOT NULL,
    id uuid NOT NULL,
    from_membership_id uuid NOT NULL,
    to_membership_id uuid NOT NULL,
    status text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    CONSTRAINT ownership_transfers_check CHECK ((from_membership_id <> to_membership_id)),
    CONSTRAINT ownership_transfers_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text, 'declined'::text, 'cancelled'::text, 'expired'::text])))
);

CREATE TABLE organizations.public_pages (
    organization_id uuid NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    open_join boolean DEFAULT true NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    updated_by uuid NOT NULL,
    instagram_handle text,
    CONSTRAINT public_pages_instagram_handle_check CHECK ((instagram_handle ~ '^[A-Za-z0-9._]{1,30}$'::text))
);

CREATE TABLE people.consents (
    organization_id uuid NOT NULL,
    id uuid NOT NULL,
    person_id uuid NOT NULL,
    purpose text NOT NULL,
    channel text NOT NULL,
    state text NOT NULL,
    method text NOT NULL,
    text_version text NOT NULL,
    recorded_by uuid,
    occurred_at timestamp with time zone NOT NULL,
    CONSTRAINT consents_channel_check CHECK ((channel = ANY (ARRAY['email'::text, 'push'::text, 'whatsapp'::text]))),
    CONSTRAINT consents_method_check CHECK ((method = ANY (ARRAY['self'::text, 'staff_on_behalf'::text, 'import'::text]))),
    CONSTRAINT consents_purpose_check CHECK ((purpose = ANY (ARRAY['marketing'::text, 'reminders'::text]))),
    CONSTRAINT consents_state_check CHECK ((state = ANY (ARRAY['granted'::text, 'withdrawn'::text])))
);

CREATE TABLE people.contact_points (
    organization_id uuid NOT NULL,
    id uuid NOT NULL,
    person_id uuid NOT NULL,
    type text NOT NULL,
    value text NOT NULL,
    is_primary boolean NOT NULL,
    verified boolean NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    CONSTRAINT contact_points_check CHECK (((type <> 'phone'::text) OR (value ~ '^\+[1-9][0-9]{6,14}$'::text))),
    CONSTRAINT contact_points_check1 CHECK (((type <> 'email'::text) OR (value = lower(value)))),
    CONSTRAINT contact_points_type_check CHECK ((type = ANY (ARRAY['email'::text, 'phone'::text])))
);

CREATE TABLE people.duplicate_candidates (
    organization_id uuid NOT NULL,
    id uuid NOT NULL,
    person_a_id uuid NOT NULL,
    person_b_id uuid NOT NULL,
    reason text NOT NULL,
    status text NOT NULL,
    resolved_by uuid,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    CONSTRAINT duplicate_candidates_check CHECK ((person_a_id < person_b_id)),
    CONSTRAINT duplicate_candidates_reason_check CHECK ((reason = ANY (ARRAY['email'::text, 'phone'::text, 'name_birth_date'::text]))),
    CONSTRAINT duplicate_candidates_status_check CHECK ((status = ANY (ARRAY['open'::text, 'merged'::text, 'not_duplicate'::text])))
);

CREATE TABLE people.people (
    organization_id uuid NOT NULL,
    id uuid NOT NULL,
    given_name text,
    family_name text,
    display_name text NOT NULL,
    birth_date date,
    status text NOT NULL,
    merged_into_id uuid,
    user_account_id uuid,
    membership_id uuid,
    source text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    avatar_media_id uuid,
    CONSTRAINT people_check CHECK (((status = 'merged'::text) = (merged_into_id IS NOT NULL))),
    CONSTRAINT people_source_check CHECK ((source = ANY (ARRAY['organization_created'::text, 'join_link'::text, 'invitation'::text, 'staff_created'::text, 'import'::text]))),
    CONSTRAINT people_status_check CHECK ((status = ANY (ARRAY['active'::text, 'archived'::text, 'anonymized'::text, 'merged'::text])))
);

CREATE TABLE people.person_notes (
    organization_id uuid NOT NULL,
    id uuid NOT NULL,
    person_id uuid NOT NULL,
    author_membership_id uuid,
    author_role text NOT NULL,
    body text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT person_notes_author_role_check CHECK ((author_role = ANY (ARRAY['owner'::text, 'admin'::text, 'staff'::text]))),
    CONSTRAINT person_notes_body_check CHECK (((length(body) >= 1) AND (length(body) <= 1000)))
);

CREATE TABLE people.person_relationships (
    organization_id uuid NOT NULL,
    id uuid NOT NULL,
    from_person_id uuid NOT NULL,
    to_person_id uuid NOT NULL,
    type text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT person_relationships_check CHECK ((from_person_id <> to_person_id)),
    CONSTRAINT person_relationships_type_check CHECK ((type = ANY (ARRAY['guardian_of'::text, 'emergency_contact_for'::text])))
);

CREATE TABLE people.person_tags (
    organization_id uuid NOT NULL,
    person_id uuid NOT NULL,
    tag_id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL
);

CREATE TABLE people.tags (
    organization_id uuid NOT NULL,
    id uuid NOT NULL,
    name text NOT NULL,
    color smallint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    CONSTRAINT tags_color_check CHECK (((color >= 1) AND (color <= 6))),
    CONSTRAINT tags_name_check CHECK (((length(name) >= 1) AND (length(name) <= 30)))
);

CREATE TABLE platform_admin.operator_notes (
    id uuid NOT NULL,
    organization_id uuid NOT NULL,
    operator_id uuid NOT NULL,
    action text NOT NULL,
    reason text NOT NULL,
    ticket text,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT operator_notes_reason_check CHECK (((length(reason) >= 1) AND (length(reason) <= 500))),
    CONSTRAINT operator_notes_ticket_check CHECK (((length(ticket) >= 1) AND (length(ticket) <= 100)))
);

CREATE TABLE platform_admin.operators (
    id uuid NOT NULL,
    email text NOT NULL,
    issuer text,
    subject text,
    status text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    CONSTRAINT operators_status_check CHECK ((status = ANY (ARRAY['active'::text, 'disabled'::text])))
);

CREATE TABLE platform_admin.tripwires (
    name text NOT NULL,
    fired_at timestamp with time zone NOT NULL,
    value integer NOT NULL
);

ALTER TABLE ONLY audit.audit_events
    ADD CONSTRAINT audit_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY authz.role_assignments
    ADD CONSTRAINT role_assignments_pkey PRIMARY KEY (organization_id, id);

ALTER TABLE ONLY authz.role_permissions
    ADD CONSTRAINT role_permissions_pkey PRIMARY KEY (role_id, permission_key);

ALTER TABLE ONLY authz.roles
    ADD CONSTRAINT roles_pkey PRIMARY KEY (id);

ALTER TABLE ONLY billing.billing_accounts
    ADD CONSTRAINT billing_accounts_pkey PRIMARY KEY (organization_id);

ALTER TABLE ONLY billing.entitlement_overrides
    ADD CONSTRAINT entitlement_overrides_pkey PRIMARY KEY (organization_id, key);

ALTER TABLE ONLY billing.plan_entitlements
    ADD CONSTRAINT plan_entitlements_pkey PRIMARY KEY (plan_version_id, key);

ALTER TABLE ONLY billing.plan_versions
    ADD CONSTRAINT plan_versions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY billing.plan_versions
    ADD CONSTRAINT plan_versions_plan_id_version_key UNIQUE (plan_id, version);

ALTER TABLE ONLY billing.plans
    ADD CONSTRAINT plans_key_key UNIQUE (key);

ALTER TABLE ONLY billing.plans
    ADD CONSTRAINT plans_pkey PRIMARY KEY (id);

ALTER TABLE ONLY billing.subscription_events
    ADD CONSTRAINT subscription_events_pkey PRIMARY KEY (organization_id, id);

ALTER TABLE ONLY billing.subscriptions
    ADD CONSTRAINT subscriptions_pkey PRIMARY KEY (organization_id, id);

ALTER TABLE ONLY identity.external_identities
    ADD CONSTRAINT external_identities_issuer_subject_key UNIQUE (issuer, subject);

ALTER TABLE ONLY identity.external_identities
    ADD CONSTRAINT external_identities_pkey PRIMARY KEY (id);

ALTER TABLE ONLY identity.rate_counters
    ADD CONSTRAINT rate_counters_pkey PRIMARY KEY (bucket, client_key, window_start);

ALTER TABLE ONLY identity.user_accounts
    ADD CONSTRAINT user_accounts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY marketing.links
    ADD CONSTRAINT links_organization_id_code_key UNIQUE (organization_id, code);

ALTER TABLE ONLY marketing.links
    ADD CONSTRAINT links_pkey PRIMARY KEY (organization_id, id);

ALTER TABLE ONLY marketplace.business_cities
    ADD CONSTRAINT business_cities_pkey PRIMARY KEY (organization_id, city_id);

ALTER TABLE ONLY marketplace.business_pictures
    ADD CONSTRAINT business_pictures_pkey PRIMARY KEY (organization_id, media_id);

ALTER TABLE ONLY marketplace.business_trades
    ADD CONSTRAINT business_trades_pkey PRIMARY KEY (organization_id, trade_id);

ALTER TABLE ONLY marketplace.businesses
    ADD CONSTRAINT businesses_pkey PRIMARY KEY (organization_id);

ALTER TABLE ONLY marketplace.cities
    ADD CONSTRAINT cities_pkey PRIMARY KEY (id);

ALTER TABLE ONLY marketplace.cities
    ADD CONSTRAINT cities_slug_key UNIQUE (slug);

ALTER TABLE ONLY marketplace.price_lines
    ADD CONSTRAINT price_lines_pkey PRIMARY KEY (organization_id, id);

ALTER TABLE ONLY marketplace.trades
    ADD CONSTRAINT trades_pkey PRIMARY KEY (id);

ALTER TABLE ONLY marketplace.trades
    ADD CONSTRAINT trades_slug_key UNIQUE (slug);

ALTER TABLE ONLY media.media_objects
    ADD CONSTRAINT media_objects_pkey PRIMARY KEY (organization_id, id);

ALTER TABLE ONLY notifications.announcements
    ADD CONSTRAINT announcements_pkey PRIMARY KEY (organization_id, id);

ALTER TABLE ONLY notifications.deliveries
    ADD CONSTRAINT deliveries_pkey PRIMARY KEY (organization_id, id);

ALTER TABLE ONLY notifications.inbox_items
    ADD CONSTRAINT inbox_items_pkey PRIMARY KEY (organization_id, id);

ALTER TABLE ONLY notifications.preference_versions
    ADD CONSTRAINT preference_versions_pkey PRIMARY KEY (organization_id, person_id);

ALTER TABLE ONLY notifications.preferences
    ADD CONSTRAINT preferences_pkey PRIMARY KEY (organization_id, person_id, "group", channel);

ALTER TABLE ONLY notifications.push_subscriptions
    ADD CONSTRAINT push_subscriptions_pkey PRIMARY KEY (organization_id, id);

ALTER TABLE ONLY notifications.quiet_hours
    ADD CONSTRAINT quiet_hours_pkey PRIMARY KEY (organization_id, person_id);

ALTER TABLE ONLY notifications.reminder_switches
    ADD CONSTRAINT reminder_switches_pkey PRIMARY KEY (organization_id, person_id, reminder);

ALTER TABLE ONLY notifications.requests
    ADD CONSTRAINT requests_pkey PRIMARY KEY (organization_id, id);

ALTER TABLE ONLY notifications.studio_settings
    ADD CONSTRAINT studio_settings_pkey PRIMARY KEY (organization_id);

ALTER TABLE ONLY notifications.templates
    ADD CONSTRAINT templates_pkey PRIMARY KEY (id);

ALTER TABLE ONLY organizations.brands
    ADD CONSTRAINT brands_pkey PRIMARY KEY (organization_id);

ALTER TABLE ONLY organizations.invitations
    ADD CONSTRAINT invitations_pkey PRIMARY KEY (organization_id, id);

ALTER TABLE ONLY organizations.invitations
    ADD CONSTRAINT invitations_token_hash_key UNIQUE (token_hash);

ALTER TABLE ONLY organizations.memberships
    ADD CONSTRAINT memberships_pkey PRIMARY KEY (organization_id, id);

ALTER TABLE ONLY organizations.organizations
    ADD CONSTRAINT organizations_join_code_hash_key UNIQUE (join_code_hash);

ALTER TABLE ONLY organizations.organizations
    ADD CONSTRAINT organizations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY organizations.organizations
    ADD CONSTRAINT organizations_slug_key UNIQUE (slug);

ALTER TABLE ONLY organizations.ownership_transfers
    ADD CONSTRAINT ownership_transfers_pkey PRIMARY KEY (organization_id, id);

ALTER TABLE ONLY organizations.public_pages
    ADD CONSTRAINT public_pages_pkey PRIMARY KEY (organization_id);

ALTER TABLE ONLY people.consents
    ADD CONSTRAINT consents_pkey PRIMARY KEY (organization_id, id);

ALTER TABLE ONLY people.contact_points
    ADD CONSTRAINT contact_points_pkey PRIMARY KEY (organization_id, id);

ALTER TABLE ONLY people.duplicate_candidates
    ADD CONSTRAINT duplicate_candidates_pkey PRIMARY KEY (organization_id, id);

ALTER TABLE ONLY people.people
    ADD CONSTRAINT people_pkey PRIMARY KEY (organization_id, id);

ALTER TABLE ONLY people.person_notes
    ADD CONSTRAINT person_notes_pkey PRIMARY KEY (organization_id, id);

ALTER TABLE ONLY people.person_relationships
    ADD CONSTRAINT person_relationships_pkey PRIMARY KEY (organization_id, id);

ALTER TABLE ONLY people.person_tags
    ADD CONSTRAINT person_tags_pkey PRIMARY KEY (organization_id, person_id, tag_id);

ALTER TABLE ONLY people.tags
    ADD CONSTRAINT tags_pkey PRIMARY KEY (organization_id, id);

ALTER TABLE ONLY platform_admin.operator_notes
    ADD CONSTRAINT operator_notes_pkey PRIMARY KEY (id);

ALTER TABLE ONLY platform_admin.operators
    ADD CONSTRAINT operators_email_key UNIQUE (email);

ALTER TABLE ONLY platform_admin.operators
    ADD CONSTRAINT operators_issuer_subject_key UNIQUE (issuer, subject);

ALTER TABLE ONLY platform_admin.operators
    ADD CONSTRAINT operators_pkey PRIMARY KEY (id);

ALTER TABLE ONLY platform_admin.tripwires
    ADD CONSTRAINT tripwires_pkey PRIMARY KEY (name);

CREATE INDEX ix_audit_events_org_time ON audit.audit_events USING btree (organization_id, occurred_at DESC);

CREATE INDEX ix_role_assignments_membership ON authz.role_assignments USING btree (organization_id, membership_id) WHERE (status = 'active'::text);

CREATE UNIQUE INDEX ux_role_assignments_live ON authz.role_assignments USING btree (organization_id, membership_id, role_id) WHERE (status = 'active'::text);

CREATE UNIQUE INDEX ux_role_assignments_one_owner ON authz.role_assignments USING btree (organization_id) WHERE ((role_id = '00000000-0000-7000-8000-000000000001'::uuid) AND (status = 'active'::text));

CREATE UNIQUE INDEX ux_roles_key ON authz.roles USING btree (COALESCE(organization_id, '00000000-0000-0000-0000-000000000000'::uuid), key);

CREATE UNIQUE INDEX ux_subscriptions_one_live ON billing.subscriptions USING btree (organization_id) WHERE (state <> 'canceled'::text);

CREATE INDEX ix_external_identities_user ON identity.external_identities USING btree (user_account_id);

CREATE INDEX ix_join_attempts_account_time ON identity.join_attempts USING btree (user_account_id, attempted_at DESC);

CREATE INDEX ix_rate_counters_window ON identity.rate_counters USING btree (window_start);

CREATE INDEX ix_user_accounts_email ON identity.user_accounts USING btree (lower(email));

CREATE INDEX ix_business_cities_city ON marketplace.business_cities USING btree (city_id);

CREATE INDEX ix_business_trades_trade ON marketplace.business_trades USING btree (trade_id);

CREATE INDEX ix_media_objects_owner ON media.media_objects USING btree (organization_id, purpose, owner_id) WHERE (status = 'ready'::text);

CREATE INDEX ix_announcements_created ON notifications.announcements USING btree (organization_id, created_at DESC);

CREATE INDEX ix_deliveries_created ON notifications.deliveries USING btree (created_at);

CREATE INDEX ix_deliveries_due ON notifications.deliveries USING btree (next_attempt_at) WHERE (status = ANY (ARRAY['queued'::text, 'retry_scheduled'::text]));

CREATE INDEX ix_inbox_person ON notifications.inbox_items USING btree (organization_id, person_id, created_at DESC);

CREATE INDEX ix_requests_created ON notifications.requests USING btree (created_at);

CREATE INDEX ix_requests_person ON notifications.requests USING btree (organization_id, person_id, created_at DESC);

CREATE UNIQUE INDEX ux_deliveries_request_channel ON notifications.deliveries USING btree (organization_id, request_id, channel);

CREATE UNIQUE INDEX ux_push_subscriptions_endpoint ON notifications.push_subscriptions USING btree (organization_id, person_id, endpoint);

CREATE UNIQUE INDEX ux_requests_dedupe ON notifications.requests USING btree (organization_id, dedupe_key);

CREATE UNIQUE INDEX ux_templates_active ON notifications.templates USING btree (COALESCE(organization_id, '00000000-0000-0000-0000-000000000000'::uuid), kind, locale, channel) WHERE (status = 'active'::text);

CREATE UNIQUE INDEX ux_templates_version ON notifications.templates USING btree (COALESCE(organization_id, '00000000-0000-0000-0000-000000000000'::uuid), kind, locale, channel, version);

CREATE INDEX ix_memberships_user ON organizations.memberships USING btree (user_account_id) WHERE (status <> 'removed'::text);

CREATE INDEX ix_organizations_created_by ON organizations.organizations USING btree (created_by_user_id);

CREATE UNIQUE INDEX ux_invitations_one_pending ON organizations.invitations USING btree (organization_id, lower(email)) WHERE (status = 'pending'::text);

CREATE UNIQUE INDEX ux_memberships_one_live ON organizations.memberships USING btree (organization_id, user_account_id) WHERE (status <> 'removed'::text);

CREATE UNIQUE INDEX ux_memberships_one_owner ON organizations.memberships USING btree (organization_id) WHERE ((role = 'owner'::text) AND (status <> 'removed'::text));

CREATE UNIQUE INDEX ux_ownership_transfers_one_pending ON organizations.ownership_transfers USING btree (organization_id) WHERE (status = 'pending'::text);

CREATE INDEX ix_consents_person ON people.consents USING btree (organization_id, person_id, purpose, channel, occurred_at DESC);

CREATE INDEX ix_contact_points_person ON people.contact_points USING btree (organization_id, person_id);

CREATE INDEX ix_contact_points_value ON people.contact_points USING btree (organization_id, type, value);

CREATE INDEX ix_people_name ON people.people USING btree (organization_id, lower(display_name));

CREATE INDEX ix_people_user ON people.people USING btree (user_account_id) WHERE (user_account_id IS NOT NULL);

CREATE INDEX ix_person_notes_person ON people.person_notes USING btree (organization_id, person_id, id DESC);

CREATE INDEX ix_person_tags_tag ON people.person_tags USING btree (organization_id, tag_id);

CREATE UNIQUE INDEX ux_contact_points_one_primary ON people.contact_points USING btree (organization_id, person_id, type) WHERE is_primary;

CREATE UNIQUE INDEX ux_duplicate_candidates_pair ON people.duplicate_candidates USING btree (organization_id, person_a_id, person_b_id);

CREATE UNIQUE INDEX ux_people_login ON people.people USING btree (organization_id, user_account_id) WHERE (user_account_id IS NOT NULL);

CREATE UNIQUE INDEX ux_people_membership ON people.people USING btree (organization_id, membership_id) WHERE (membership_id IS NOT NULL);

CREATE UNIQUE INDEX ux_person_relationships ON people.person_relationships USING btree (organization_id, from_person_id, to_person_id, type);

CREATE UNIQUE INDEX ux_tags_name ON people.tags USING btree (organization_id, lower(name));

CREATE INDEX ix_operator_notes_org ON platform_admin.operator_notes USING btree (organization_id, created_at DESC);

CREATE TRIGGER role_assignments_role_in_scope BEFORE INSERT OR UPDATE OF role_id, organization_id ON authz.role_assignments FOR EACH ROW EXECUTE FUNCTION authz.role_assignment_in_scope();

ALTER TABLE ONLY audit.audit_events
    ADD CONSTRAINT audit_events_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations.organizations(id);

ALTER TABLE ONLY authz.role_assignments
    ADD CONSTRAINT role_assignments_organization_id_membership_id_fkey FOREIGN KEY (organization_id, membership_id) REFERENCES organizations.memberships(organization_id, id);

ALTER TABLE ONLY authz.role_assignments
    ADD CONSTRAINT role_assignments_role_id_fkey FOREIGN KEY (role_id) REFERENCES authz.roles(id);

ALTER TABLE ONLY authz.role_permissions
    ADD CONSTRAINT role_permissions_role_id_fkey FOREIGN KEY (role_id) REFERENCES authz.roles(id);

ALTER TABLE ONLY authz.roles
    ADD CONSTRAINT roles_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations.organizations(id);

ALTER TABLE ONLY billing.billing_accounts
    ADD CONSTRAINT billing_accounts_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations.organizations(id);

ALTER TABLE ONLY billing.entitlement_overrides
    ADD CONSTRAINT entitlement_overrides_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations.organizations(id);

ALTER TABLE ONLY billing.plan_entitlements
    ADD CONSTRAINT plan_entitlements_plan_version_id_fkey FOREIGN KEY (plan_version_id) REFERENCES billing.plan_versions(id);

ALTER TABLE ONLY billing.plan_versions
    ADD CONSTRAINT plan_versions_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES billing.plans(id);

ALTER TABLE ONLY billing.subscription_events
    ADD CONSTRAINT subscription_events_organization_id_subscription_id_fkey FOREIGN KEY (organization_id, subscription_id) REFERENCES billing.subscriptions(organization_id, id);

ALTER TABLE ONLY billing.subscriptions
    ADD CONSTRAINT subscriptions_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations.organizations(id);

ALTER TABLE ONLY billing.subscriptions
    ADD CONSTRAINT subscriptions_plan_version_id_fkey FOREIGN KEY (plan_version_id) REFERENCES billing.plan_versions(id);

ALTER TABLE ONLY identity.external_identities
    ADD CONSTRAINT external_identities_user_account_id_fkey FOREIGN KEY (user_account_id) REFERENCES identity.user_accounts(id) ON DELETE CASCADE;

ALTER TABLE ONLY identity.join_attempts
    ADD CONSTRAINT join_attempts_user_account_id_fkey FOREIGN KEY (user_account_id) REFERENCES identity.user_accounts(id) ON DELETE CASCADE;

ALTER TABLE ONLY marketing.links
    ADD CONSTRAINT links_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations.organizations(id);

ALTER TABLE ONLY marketplace.business_cities
    ADD CONSTRAINT business_cities_city_id_fkey FOREIGN KEY (city_id) REFERENCES marketplace.cities(id);

ALTER TABLE ONLY marketplace.business_cities
    ADD CONSTRAINT business_cities_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES marketplace.businesses(organization_id);

ALTER TABLE ONLY marketplace.business_pictures
    ADD CONSTRAINT business_pictures_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES marketplace.businesses(organization_id);

ALTER TABLE ONLY marketplace.business_pictures
    ADD CONSTRAINT business_pictures_organization_id_media_id_fkey FOREIGN KEY (organization_id, media_id) REFERENCES media.media_objects(organization_id, id);

ALTER TABLE ONLY marketplace.business_trades
    ADD CONSTRAINT business_trades_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES marketplace.businesses(organization_id);

ALTER TABLE ONLY marketplace.business_trades
    ADD CONSTRAINT business_trades_trade_id_fkey FOREIGN KEY (trade_id) REFERENCES marketplace.trades(id);

ALTER TABLE ONLY marketplace.businesses
    ADD CONSTRAINT businesses_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations.organizations(id);

ALTER TABLE ONLY marketplace.price_lines
    ADD CONSTRAINT price_lines_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES marketplace.businesses(organization_id);

ALTER TABLE ONLY media.media_objects
    ADD CONSTRAINT media_objects_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations.organizations(id);

ALTER TABLE ONLY notifications.announcements
    ADD CONSTRAINT announcements_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations.organizations(id);

ALTER TABLE ONLY notifications.announcements
    ADD CONSTRAINT announcements_organization_id_sent_by_fkey FOREIGN KEY (organization_id, sent_by) REFERENCES organizations.memberships(organization_id, id);

ALTER TABLE ONLY notifications.deliveries
    ADD CONSTRAINT deliveries_organization_id_request_id_fkey FOREIGN KEY (organization_id, request_id) REFERENCES notifications.requests(organization_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY notifications.inbox_items
    ADD CONSTRAINT inbox_items_organization_id_person_id_fkey FOREIGN KEY (organization_id, person_id) REFERENCES people.people(organization_id, id);

ALTER TABLE ONLY notifications.inbox_items
    ADD CONSTRAINT inbox_items_request_fk FOREIGN KEY (organization_id, request_id) REFERENCES notifications.requests(organization_id, id) ON DELETE SET NULL (request_id);

ALTER TABLE ONLY notifications.preference_versions
    ADD CONSTRAINT preference_versions_organization_id_person_id_fkey FOREIGN KEY (organization_id, person_id) REFERENCES people.people(organization_id, id);

ALTER TABLE ONLY notifications.preferences
    ADD CONSTRAINT preferences_organization_id_person_id_fkey FOREIGN KEY (organization_id, person_id) REFERENCES people.people(organization_id, id);

ALTER TABLE ONLY notifications.push_subscriptions
    ADD CONSTRAINT push_subscriptions_organization_id_person_id_fkey FOREIGN KEY (organization_id, person_id) REFERENCES people.people(organization_id, id);

ALTER TABLE ONLY notifications.quiet_hours
    ADD CONSTRAINT quiet_hours_organization_id_person_id_fkey FOREIGN KEY (organization_id, person_id) REFERENCES people.people(organization_id, id);

ALTER TABLE ONLY notifications.reminder_switches
    ADD CONSTRAINT reminder_switches_organization_id_person_id_fkey FOREIGN KEY (organization_id, person_id) REFERENCES people.people(organization_id, id);

ALTER TABLE ONLY notifications.requests
    ADD CONSTRAINT requests_organization_id_person_id_fkey FOREIGN KEY (organization_id, person_id) REFERENCES people.people(organization_id, id);

ALTER TABLE ONLY notifications.studio_settings
    ADD CONSTRAINT studio_settings_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations.organizations(id);

ALTER TABLE ONLY notifications.templates
    ADD CONSTRAINT templates_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations.organizations(id);

ALTER TABLE ONLY organizations.brands
    ADD CONSTRAINT brands_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations.organizations(id);

ALTER TABLE ONLY organizations.invitations
    ADD CONSTRAINT invitations_organization_id_accepted_membership_id_fkey FOREIGN KEY (organization_id, accepted_membership_id) REFERENCES organizations.memberships(organization_id, id);

ALTER TABLE ONLY organizations.invitations
    ADD CONSTRAINT invitations_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations.organizations(id);

ALTER TABLE ONLY organizations.invitations
    ADD CONSTRAINT invitations_organization_id_invited_by_membership_id_fkey FOREIGN KEY (organization_id, invited_by_membership_id) REFERENCES organizations.memberships(organization_id, id);

ALTER TABLE ONLY organizations.invitations
    ADD CONSTRAINT invitations_person_fkey FOREIGN KEY (organization_id, person_id) REFERENCES people.people(organization_id, id);

ALTER TABLE ONLY organizations.memberships
    ADD CONSTRAINT memberships_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations.organizations(id);

ALTER TABLE ONLY organizations.memberships
    ADD CONSTRAINT memberships_source_link FOREIGN KEY (organization_id, source_link_id) REFERENCES marketing.links(organization_id, id);

ALTER TABLE ONLY organizations.memberships
    ADD CONSTRAINT memberships_user_account_id_fkey FOREIGN KEY (user_account_id) REFERENCES identity.user_accounts(id) ON DELETE SET NULL;

ALTER TABLE ONLY organizations.organizations
    ADD CONSTRAINT organizations_created_by_user_id_fkey FOREIGN KEY (created_by_user_id) REFERENCES identity.user_accounts(id) ON DELETE SET NULL;

ALTER TABLE ONLY organizations.ownership_transfers
    ADD CONSTRAINT ownership_transfers_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations.organizations(id);

ALTER TABLE ONLY organizations.ownership_transfers
    ADD CONSTRAINT ownership_transfers_organization_id_from_membership_id_fkey FOREIGN KEY (organization_id, from_membership_id) REFERENCES organizations.memberships(organization_id, id);

ALTER TABLE ONLY organizations.ownership_transfers
    ADD CONSTRAINT ownership_transfers_organization_id_to_membership_id_fkey FOREIGN KEY (organization_id, to_membership_id) REFERENCES organizations.memberships(organization_id, id);

ALTER TABLE ONLY organizations.public_pages
    ADD CONSTRAINT public_pages_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations.organizations(id);

ALTER TABLE ONLY people.consents
    ADD CONSTRAINT consents_organization_id_person_id_fkey FOREIGN KEY (organization_id, person_id) REFERENCES people.people(organization_id, id);

ALTER TABLE ONLY people.contact_points
    ADD CONSTRAINT contact_points_organization_id_person_id_fkey FOREIGN KEY (organization_id, person_id) REFERENCES people.people(organization_id, id);

ALTER TABLE ONLY people.duplicate_candidates
    ADD CONSTRAINT duplicate_candidates_organization_id_person_a_id_fkey FOREIGN KEY (organization_id, person_a_id) REFERENCES people.people(organization_id, id);

ALTER TABLE ONLY people.duplicate_candidates
    ADD CONSTRAINT duplicate_candidates_organization_id_person_b_id_fkey FOREIGN KEY (organization_id, person_b_id) REFERENCES people.people(organization_id, id);

ALTER TABLE ONLY people.people
    ADD CONSTRAINT people_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations.organizations(id);

ALTER TABLE ONLY people.people
    ADD CONSTRAINT people_organization_id_membership_id_fkey FOREIGN KEY (organization_id, membership_id) REFERENCES organizations.memberships(organization_id, id);

ALTER TABLE ONLY people.people
    ADD CONSTRAINT people_organization_id_merged_into_id_fkey FOREIGN KEY (organization_id, merged_into_id) REFERENCES people.people(organization_id, id);

ALTER TABLE ONLY people.people
    ADD CONSTRAINT people_user_account_id_fkey FOREIGN KEY (user_account_id) REFERENCES identity.user_accounts(id) ON DELETE SET NULL;

ALTER TABLE ONLY people.person_notes
    ADD CONSTRAINT person_notes_organization_id_author_membership_id_fkey FOREIGN KEY (organization_id, author_membership_id) REFERENCES organizations.memberships(organization_id, id) ON DELETE SET NULL (author_membership_id);

ALTER TABLE ONLY people.person_notes
    ADD CONSTRAINT person_notes_organization_id_person_id_fkey FOREIGN KEY (organization_id, person_id) REFERENCES people.people(organization_id, id);

ALTER TABLE ONLY people.person_relationships
    ADD CONSTRAINT person_relationships_organization_id_from_person_id_fkey FOREIGN KEY (organization_id, from_person_id) REFERENCES people.people(organization_id, id);

ALTER TABLE ONLY people.person_relationships
    ADD CONSTRAINT person_relationships_organization_id_to_person_id_fkey FOREIGN KEY (organization_id, to_person_id) REFERENCES people.people(organization_id, id);

ALTER TABLE ONLY people.person_tags
    ADD CONSTRAINT person_tags_organization_id_person_id_fkey FOREIGN KEY (organization_id, person_id) REFERENCES people.people(organization_id, id);

ALTER TABLE ONLY people.person_tags
    ADD CONSTRAINT person_tags_organization_id_tag_id_fkey FOREIGN KEY (organization_id, tag_id) REFERENCES people.tags(organization_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY people.tags
    ADD CONSTRAINT tags_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations.organizations(id);

ALTER TABLE ONLY platform_admin.operator_notes
    ADD CONSTRAINT operator_notes_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations.organizations(id);

ALTER TABLE audit.audit_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY audit_events_app_insert ON audit.audit_events FOR INSERT TO $app_role$ WITH CHECK (((organization_id IS NULL) OR (organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)));

CREATE POLICY audit_events_app_select ON audit.audit_events FOR SELECT TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY audit_events_platform ON audit.audit_events TO $platform_role$ USING (true) WITH CHECK (true);

ALTER TABLE authz.role_assignments ENABLE ROW LEVEL SECURITY;

CREATE POLICY role_assignments_app_delete ON authz.role_assignments FOR DELETE TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY role_assignments_app_insert ON authz.role_assignments FOR INSERT TO $app_role$ WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY role_assignments_app_select ON authz.role_assignments FOR SELECT TO $app_role$ USING (((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid) OR (EXISTS ( SELECT 1
   FROM organizations.memberships m
  WHERE ((m.organization_id = role_assignments.organization_id) AND (m.id = role_assignments.membership_id) AND (m.user_account_id = (NULLIF(current_setting('app.user_account_id'::text, true), ''::text))::uuid))))));

CREATE POLICY role_assignments_app_update ON authz.role_assignments FOR UPDATE TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY role_assignments_platform ON authz.role_assignments TO $platform_role$ USING (true) WITH CHECK (true);

ALTER TABLE authz.role_permissions ENABLE ROW LEVEL SECURITY;

CREATE POLICY role_permissions_app_delete ON authz.role_permissions FOR DELETE TO $app_role$ USING ((EXISTS ( SELECT 1
   FROM authz.roles r
  WHERE ((r.id = role_permissions.role_id) AND (r.organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)))));

CREATE POLICY role_permissions_app_insert ON authz.role_permissions FOR INSERT TO $app_role$ WITH CHECK ((EXISTS ( SELECT 1
   FROM authz.roles r
  WHERE ((r.id = role_permissions.role_id) AND (r.organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)))));

CREATE POLICY role_permissions_app_select ON authz.role_permissions FOR SELECT TO $app_role$ USING ((EXISTS ( SELECT 1
   FROM authz.roles r
  WHERE (r.id = role_permissions.role_id))));

CREATE POLICY role_permissions_platform ON authz.role_permissions TO $platform_role$ USING (true);

ALTER TABLE authz.roles ENABLE ROW LEVEL SECURITY;

CREATE POLICY roles_app_delete ON authz.roles FOR DELETE TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY roles_app_insert ON authz.roles FOR INSERT TO $app_role$ WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY roles_app_select ON authz.roles FOR SELECT TO $app_role$ USING (((organization_id IS NULL) OR (organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid) OR (EXISTS ( SELECT 1
   FROM organizations.memberships m
  WHERE ((m.organization_id = roles.organization_id) AND (m.user_account_id = (NULLIF(current_setting('app.user_account_id'::text, true), ''::text))::uuid) AND (m.status <> 'removed'::text))))));

CREATE POLICY roles_app_update ON authz.roles FOR UPDATE TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY roles_platform ON authz.roles TO $platform_role$ USING (true);

ALTER TABLE billing.billing_accounts ENABLE ROW LEVEL SECURITY;

CREATE POLICY billing_accounts_app ON billing.billing_accounts TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY billing_accounts_platform ON billing.billing_accounts TO $platform_role$ USING (true);

ALTER TABLE billing.entitlement_overrides ENABLE ROW LEVEL SECURITY;

CREATE POLICY entitlement_overrides_app ON billing.entitlement_overrides TO $app_role$ USING (((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid) OR (EXISTS ( SELECT 1
   FROM organizations.memberships m
  WHERE ((m.organization_id = entitlement_overrides.organization_id) AND (m.user_account_id = (NULLIF(current_setting('app.user_account_id'::text, true), ''::text))::uuid))))));

CREATE POLICY entitlement_overrides_platform ON billing.entitlement_overrides TO $platform_role$ USING (true) WITH CHECK (true);

ALTER TABLE billing.subscription_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY subscription_events_app ON billing.subscription_events TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY subscription_events_platform ON billing.subscription_events TO $platform_role$ USING (true) WITH CHECK (true);

ALTER TABLE billing.subscriptions ENABLE ROW LEVEL SECURITY;

CREATE POLICY subscriptions_app ON billing.subscriptions TO $app_role$ USING (((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid) OR (EXISTS ( SELECT 1
   FROM organizations.memberships m
  WHERE ((m.organization_id = subscriptions.organization_id) AND (m.user_account_id = (NULLIF(current_setting('app.user_account_id'::text, true), ''::text))::uuid)))))) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY subscriptions_platform ON billing.subscriptions TO $platform_role$ USING (true) WITH CHECK (true);

ALTER TABLE identity.external_identities ENABLE ROW LEVEL SECURITY;

CREATE POLICY external_identities_app ON identity.external_identities TO $app_role$ USING ((user_account_id = (NULLIF(current_setting('app.user_account_id'::text, true), ''::text))::uuid)) WITH CHECK ((user_account_id = (NULLIF(current_setting('app.user_account_id'::text, true), ''::text))::uuid));

ALTER TABLE identity.user_accounts ENABLE ROW LEVEL SECURITY;

CREATE POLICY user_accounts_app ON identity.user_accounts TO $app_role$ USING ((id = (NULLIF(current_setting('app.user_account_id'::text, true), ''::text))::uuid)) WITH CHECK ((id = (NULLIF(current_setting('app.user_account_id'::text, true), ''::text))::uuid));

CREATE POLICY user_accounts_platform ON identity.user_accounts FOR SELECT TO $platform_role$ USING (true);

ALTER TABLE marketing.links ENABLE ROW LEVEL SECURITY;

CREATE POLICY links_app ON marketing.links TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

ALTER TABLE marketplace.business_cities ENABLE ROW LEVEL SECURITY;

CREATE POLICY business_cities_app ON marketplace.business_cities TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY business_cities_platform ON marketplace.business_cities TO $platform_role$ USING (true);

ALTER TABLE marketplace.business_pictures ENABLE ROW LEVEL SECURITY;

CREATE POLICY business_pictures_app ON marketplace.business_pictures TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY business_pictures_platform ON marketplace.business_pictures TO $platform_role$ USING (true);

ALTER TABLE marketplace.business_trades ENABLE ROW LEVEL SECURITY;

CREATE POLICY business_trades_app ON marketplace.business_trades TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY business_trades_platform ON marketplace.business_trades TO $platform_role$ USING (true);

ALTER TABLE marketplace.businesses ENABLE ROW LEVEL SECURITY;

CREATE POLICY businesses_app ON marketplace.businesses TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY businesses_platform ON marketplace.businesses TO $platform_role$ USING (true);

ALTER TABLE marketplace.price_lines ENABLE ROW LEVEL SECURITY;

CREATE POLICY price_lines_app ON marketplace.price_lines TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY price_lines_platform ON marketplace.price_lines TO $platform_role$ USING (true);

ALTER TABLE media.media_objects ENABLE ROW LEVEL SECURITY;

CREATE POLICY media_objects_app ON media.media_objects TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY media_objects_platform ON media.media_objects TO $platform_role$ USING (true);

ALTER TABLE notifications.announcements ENABLE ROW LEVEL SECURITY;

CREATE POLICY announcements_app ON notifications.announcements TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY announcements_platform ON notifications.announcements TO $platform_role$ USING (true);

ALTER TABLE notifications.deliveries ENABLE ROW LEVEL SECURITY;

CREATE POLICY deliveries_app ON notifications.deliveries TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY deliveries_platform ON notifications.deliveries TO $platform_role$ USING (true) WITH CHECK (true);

ALTER TABLE notifications.inbox_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY inbox_items_app ON notifications.inbox_items TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY inbox_items_platform ON notifications.inbox_items TO $platform_role$ USING (true) WITH CHECK (true);

ALTER TABLE notifications.preference_versions ENABLE ROW LEVEL SECURITY;

CREATE POLICY preference_versions_app ON notifications.preference_versions TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY preference_versions_platform ON notifications.preference_versions TO $platform_role$ USING (true);

ALTER TABLE notifications.preferences ENABLE ROW LEVEL SECURITY;

CREATE POLICY preferences_app ON notifications.preferences TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY preferences_platform ON notifications.preferences TO $platform_role$ USING (true);

ALTER TABLE notifications.push_subscriptions ENABLE ROW LEVEL SECURITY;

CREATE POLICY push_subscriptions_app ON notifications.push_subscriptions TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY push_subscriptions_platform ON notifications.push_subscriptions TO $platform_role$ USING (true) WITH CHECK (true);

ALTER TABLE notifications.quiet_hours ENABLE ROW LEVEL SECURITY;

CREATE POLICY quiet_hours_app ON notifications.quiet_hours TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY quiet_hours_platform ON notifications.quiet_hours TO $platform_role$ USING (true);

ALTER TABLE notifications.reminder_switches ENABLE ROW LEVEL SECURITY;

CREATE POLICY reminder_switches_app ON notifications.reminder_switches TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

ALTER TABLE notifications.requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY requests_app ON notifications.requests TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY requests_platform ON notifications.requests TO $platform_role$ USING (true) WITH CHECK (true);

ALTER TABLE notifications.studio_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY studio_settings_app ON notifications.studio_settings TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY studio_settings_platform ON notifications.studio_settings TO $platform_role$ USING (true);

ALTER TABLE notifications.templates ENABLE ROW LEVEL SECURITY;

CREATE POLICY templates_app ON notifications.templates FOR SELECT TO $app_role$ USING (((organization_id IS NULL) OR (organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)));

CREATE POLICY templates_app_insert ON notifications.templates FOR INSERT TO $app_role$ WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY templates_app_update ON notifications.templates FOR UPDATE TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY templates_platform ON notifications.templates TO $platform_role$ USING (true);

ALTER TABLE organizations.brands ENABLE ROW LEVEL SECURITY;

CREATE POLICY brands_app ON organizations.brands TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY brands_platform ON organizations.brands TO $platform_role$ USING (true);

ALTER TABLE organizations.invitations ENABLE ROW LEVEL SECURITY;

CREATE POLICY invitations_app ON organizations.invitations TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY invitations_platform ON organizations.invitations TO $platform_role$ USING (true);

ALTER TABLE organizations.memberships ENABLE ROW LEVEL SECURITY;

CREATE POLICY memberships_app_delete ON organizations.memberships FOR DELETE TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY memberships_app_insert ON organizations.memberships FOR INSERT TO $app_role$ WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY memberships_app_select ON organizations.memberships FOR SELECT TO $app_role$ USING (((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid) OR (user_account_id = (NULLIF(current_setting('app.user_account_id'::text, true), ''::text))::uuid)));

CREATE POLICY memberships_app_update ON organizations.memberships FOR UPDATE TO $app_role$ USING (((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid) OR (user_account_id = (NULLIF(current_setting('app.user_account_id'::text, true), ''::text))::uuid))) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY memberships_platform ON organizations.memberships TO $platform_role$ USING (true);

ALTER TABLE organizations.organizations ENABLE ROW LEVEL SECURITY;

CREATE POLICY organizations_app_insert ON organizations.organizations FOR INSERT TO $app_role$ WITH CHECK ((created_by_user_id = (NULLIF(current_setting('app.user_account_id'::text, true), ''::text))::uuid));

CREATE POLICY organizations_app_select ON organizations.organizations FOR SELECT TO $app_role$ USING (((id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid) OR (EXISTS ( SELECT 1
   FROM organizations.memberships m
  WHERE ((m.organization_id = organizations.id) AND (m.user_account_id = (NULLIF(current_setting('app.user_account_id'::text, true), ''::text))::uuid) AND (m.status <> 'removed'::text))))));

CREATE POLICY organizations_app_update ON organizations.organizations FOR UPDATE TO $app_role$ USING ((id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY organizations_platform ON organizations.organizations TO $platform_role$ USING (true) WITH CHECK (true);

ALTER TABLE organizations.ownership_transfers ENABLE ROW LEVEL SECURITY;

CREATE POLICY ownership_transfers_app_delete ON organizations.ownership_transfers FOR DELETE TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY ownership_transfers_app_insert ON organizations.ownership_transfers FOR INSERT TO $app_role$ WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY ownership_transfers_app_select ON organizations.ownership_transfers FOR SELECT TO $app_role$ USING (((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid) OR (EXISTS ( SELECT 1
   FROM organizations.memberships m
  WHERE ((m.organization_id = ownership_transfers.organization_id) AND (m.id = ANY (ARRAY[ownership_transfers.from_membership_id, ownership_transfers.to_membership_id])) AND (m.user_account_id = (NULLIF(current_setting('app.user_account_id'::text, true), ''::text))::uuid))))));

CREATE POLICY ownership_transfers_app_update ON organizations.ownership_transfers FOR UPDATE TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY ownership_transfers_platform ON organizations.ownership_transfers TO $platform_role$ USING (true);

ALTER TABLE organizations.public_pages ENABLE ROW LEVEL SECURITY;

CREATE POLICY public_pages_app ON organizations.public_pages TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY public_pages_platform ON organizations.public_pages TO $platform_role$ USING (true);

ALTER TABLE people.consents ENABLE ROW LEVEL SECURITY;

CREATE POLICY consents_app ON people.consents TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY consents_platform ON people.consents TO $platform_role$ USING (true);

ALTER TABLE people.contact_points ENABLE ROW LEVEL SECURITY;

CREATE POLICY contact_points_app ON people.contact_points TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY contact_points_platform ON people.contact_points TO $platform_role$ USING (true);

ALTER TABLE people.duplicate_candidates ENABLE ROW LEVEL SECURITY;

CREATE POLICY duplicate_candidates_app ON people.duplicate_candidates TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY duplicate_candidates_platform ON people.duplicate_candidates TO $platform_role$ USING (true);

ALTER TABLE people.people ENABLE ROW LEVEL SECURITY;

CREATE POLICY people_app_select ON people.people FOR SELECT TO $app_role$ USING (((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid) OR (user_account_id = (NULLIF(current_setting('app.user_account_id'::text, true), ''::text))::uuid)));

CREATE POLICY people_app_write ON people.people TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY people_platform ON people.people TO $platform_role$ USING (true);

ALTER TABLE people.person_notes ENABLE ROW LEVEL SECURITY;

CREATE POLICY person_notes_app ON people.person_notes TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY person_notes_platform ON people.person_notes TO $platform_role$ USING (true);

ALTER TABLE people.person_relationships ENABLE ROW LEVEL SECURITY;

CREATE POLICY person_relationships_app ON people.person_relationships TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY person_relationships_platform ON people.person_relationships TO $platform_role$ USING (true);

ALTER TABLE people.person_tags ENABLE ROW LEVEL SECURITY;

CREATE POLICY person_tags_app ON people.person_tags TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY person_tags_platform ON people.person_tags TO $platform_role$ USING (true);

ALTER TABLE people.tags ENABLE ROW LEVEL SECURITY;

CREATE POLICY tags_app ON people.tags TO $app_role$ USING ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid)) WITH CHECK ((organization_id = (NULLIF(current_setting('app.organization_id'::text, true), ''::text))::uuid));

CREATE POLICY tags_platform ON people.tags TO $platform_role$ USING (true);

GRANT USAGE ON SCHEMA audit TO $app_role$;
GRANT USAGE ON SCHEMA audit TO $platform_role$;

GRANT USAGE ON SCHEMA authz TO $app_role$;
GRANT USAGE ON SCHEMA authz TO $platform_role$;

GRANT USAGE ON SCHEMA billing TO $app_role$;
GRANT USAGE ON SCHEMA billing TO $platform_role$;

GRANT USAGE ON SCHEMA identity TO $app_role$;
GRANT USAGE ON SCHEMA identity TO $platform_role$;

GRANT USAGE ON SCHEMA marketing TO $app_role$;
GRANT USAGE ON SCHEMA marketing TO $platform_role$;

GRANT USAGE ON SCHEMA marketplace TO $app_role$;
GRANT USAGE ON SCHEMA marketplace TO $platform_role$;

GRANT USAGE ON SCHEMA media TO $app_role$;
GRANT USAGE ON SCHEMA media TO $platform_role$;

GRANT USAGE ON SCHEMA notifications TO $app_role$;
GRANT USAGE ON SCHEMA notifications TO $platform_role$;

GRANT USAGE ON SCHEMA organizations TO $app_role$;
GRANT USAGE ON SCHEMA organizations TO $platform_role$;

GRANT USAGE ON SCHEMA people TO $app_role$;
GRANT USAGE ON SCHEMA people TO $platform_role$;

GRANT USAGE ON SCHEMA platform_admin TO $platform_role$;

REVOKE ALL ON FUNCTION identity.find_account_by_external_identity(issuer text, subject text) FROM PUBLIC;
GRANT ALL ON FUNCTION identity.find_account_by_external_identity(issuer text, subject text) TO $app_role$;

REVOKE ALL ON FUNCTION identity.find_account_profiles(ids uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION identity.find_account_profiles(ids uuid[]) TO $app_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE organizations.invitations TO $app_role$;
GRANT SELECT,DELETE ON TABLE organizations.invitations TO $platform_role$;

REVOKE ALL ON FUNCTION organizations.find_invitation_by_token_hash(token_hash bytea) FROM PUBLIC;
GRANT ALL ON FUNCTION organizations.find_invitation_by_token_hash(token_hash bytea) TO $app_role$;

REVOKE ALL ON FUNCTION organizations.find_organization_by_join_code_hash(join_code_hash bytea) FROM PUBLIC;
GRANT ALL ON FUNCTION organizations.find_organization_by_join_code_hash(join_code_hash bytea) TO $app_role$;

REVOKE ALL ON FUNCTION platform_admin.delete_organization(target uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION platform_admin.delete_organization(target uuid) TO $platform_role$;

GRANT SELECT,INSERT ON TABLE audit.audit_events TO $app_role$;
GRANT SELECT,INSERT ON TABLE audit.audit_events TO $platform_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE authz.role_assignments TO $app_role$;
GRANT SELECT,INSERT,UPDATE ON TABLE authz.role_assignments TO $platform_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE authz.role_permissions TO $app_role$;
GRANT SELECT ON TABLE authz.role_permissions TO $platform_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE authz.roles TO $app_role$;
GRANT SELECT ON TABLE authz.roles TO $platform_role$;

GRANT SELECT,INSERT ON TABLE billing.billing_accounts TO $app_role$;
GRANT SELECT ON TABLE billing.billing_accounts TO $platform_role$;

GRANT UPDATE(billing_email) ON TABLE billing.billing_accounts TO $app_role$;

GRANT UPDATE(legal_name) ON TABLE billing.billing_accounts TO $app_role$;

GRANT UPDATE(business_id) ON TABLE billing.billing_accounts TO $app_role$;

GRANT UPDATE(updated_at) ON TABLE billing.billing_accounts TO $app_role$;

GRANT UPDATE(version) ON TABLE billing.billing_accounts TO $app_role$;

GRANT SELECT ON TABLE billing.entitlement_overrides TO $app_role$;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE billing.entitlement_overrides TO $platform_role$;

GRANT SELECT ON TABLE billing.plan_entitlements TO $app_role$;
GRANT SELECT ON TABLE billing.plan_entitlements TO $platform_role$;

GRANT SELECT ON TABLE billing.plan_versions TO $app_role$;
GRANT SELECT ON TABLE billing.plan_versions TO $platform_role$;

GRANT SELECT ON TABLE billing.plans TO $app_role$;
GRANT SELECT ON TABLE billing.plans TO $platform_role$;

GRANT SELECT,INSERT ON TABLE billing.subscription_events TO $app_role$;
GRANT SELECT,INSERT ON TABLE billing.subscription_events TO $platform_role$;

GRANT SELECT,INSERT ON TABLE billing.subscriptions TO $app_role$;
GRANT SELECT,INSERT,UPDATE ON TABLE billing.subscriptions TO $platform_role$;

GRANT SELECT,INSERT ON TABLE identity.external_identities TO $app_role$;

GRANT SELECT,INSERT,DELETE ON TABLE identity.join_attempts TO $app_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE identity.rate_counters TO $app_role$;

GRANT SELECT,INSERT,DELETE ON TABLE identity.user_accounts TO $app_role$;
GRANT SELECT ON TABLE identity.user_accounts TO $platform_role$;

GRANT UPDATE(email) ON TABLE identity.user_accounts TO $app_role$;

GRANT UPDATE(email_verified) ON TABLE identity.user_accounts TO $app_role$;

GRANT UPDATE(display_name) ON TABLE identity.user_accounts TO $app_role$;

GRANT UPDATE(locale) ON TABLE identity.user_accounts TO $app_role$;

GRANT UPDATE(identity_synced_at) ON TABLE identity.user_accounts TO $app_role$;

GRANT UPDATE(updated_at) ON TABLE identity.user_accounts TO $app_role$;

GRANT UPDATE(version) ON TABLE identity.user_accounts TO $app_role$;

GRANT UPDATE(mfa_enabled) ON TABLE identity.user_accounts TO $app_role$;

GRANT SELECT,INSERT ON TABLE marketing.links TO $app_role$;

GRANT UPDATE(show_name) ON TABLE marketing.links TO $app_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE marketplace.business_cities TO $app_role$;
GRANT SELECT ON TABLE marketplace.business_cities TO $platform_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE marketplace.business_pictures TO $app_role$;
GRANT SELECT ON TABLE marketplace.business_pictures TO $platform_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE marketplace.business_trades TO $app_role$;
GRANT SELECT ON TABLE marketplace.business_trades TO $platform_role$;

GRANT SELECT,INSERT,UPDATE ON TABLE marketplace.businesses TO $app_role$;
GRANT SELECT ON TABLE marketplace.businesses TO $platform_role$;

GRANT SELECT ON TABLE marketplace.cities TO $app_role$;
GRANT SELECT ON TABLE marketplace.cities TO $platform_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE marketplace.price_lines TO $app_role$;
GRANT SELECT ON TABLE marketplace.price_lines TO $platform_role$;

GRANT SELECT ON TABLE marketplace.trades TO $app_role$;
GRANT SELECT ON TABLE marketplace.trades TO $platform_role$;

GRANT SELECT,INSERT,UPDATE ON TABLE media.media_objects TO $app_role$;
GRANT SELECT ON TABLE media.media_objects TO $platform_role$;

GRANT SELECT,INSERT ON TABLE notifications.announcements TO $app_role$;
GRANT SELECT,DELETE ON TABLE notifications.announcements TO $platform_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE notifications.deliveries TO $app_role$;
GRANT SELECT,INSERT,DELETE ON TABLE notifications.deliveries TO $platform_role$;

GRANT UPDATE(status) ON TABLE notifications.deliveries TO $platform_role$;

GRANT UPDATE(skip_reason) ON TABLE notifications.deliveries TO $platform_role$;

GRANT UPDATE(attempts) ON TABLE notifications.deliveries TO $platform_role$;

GRANT UPDATE(next_attempt_at) ON TABLE notifications.deliveries TO $platform_role$;

GRANT UPDATE(provider_message_id) ON TABLE notifications.deliveries TO $platform_role$;

GRANT UPDATE(last_error_code) ON TABLE notifications.deliveries TO $platform_role$;

GRANT UPDATE(updated_at) ON TABLE notifications.deliveries TO $platform_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE notifications.inbox_items TO $app_role$;
GRANT SELECT,INSERT,DELETE ON TABLE notifications.inbox_items TO $platform_role$;

GRANT UPDATE(request_id) ON TABLE notifications.inbox_items TO $platform_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE notifications.preference_versions TO $app_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE notifications.preferences TO $app_role$;
GRANT SELECT ON TABLE notifications.preferences TO $platform_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE notifications.push_subscriptions TO $app_role$;
GRANT SELECT,DELETE ON TABLE notifications.push_subscriptions TO $platform_role$;

GRANT UPDATE(last_success_at) ON TABLE notifications.push_subscriptions TO $platform_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE notifications.quiet_hours TO $app_role$;
GRANT SELECT ON TABLE notifications.quiet_hours TO $platform_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE notifications.reminder_switches TO $app_role$;

GRANT SELECT,INSERT,DELETE ON TABLE notifications.requests TO $app_role$;
GRANT SELECT,INSERT,DELETE ON TABLE notifications.requests TO $platform_role$;

GRANT SELECT,INSERT,UPDATE ON TABLE notifications.studio_settings TO $app_role$;
GRANT SELECT ON TABLE notifications.studio_settings TO $platform_role$;

GRANT SELECT,INSERT ON TABLE notifications.templates TO $app_role$;
GRANT SELECT ON TABLE notifications.templates TO $platform_role$;

GRANT UPDATE(status) ON TABLE notifications.templates TO $app_role$;

GRANT SELECT,INSERT,UPDATE ON TABLE organizations.brands TO $app_role$;
GRANT SELECT ON TABLE organizations.brands TO $platform_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE organizations.memberships TO $app_role$;
GRANT SELECT ON TABLE organizations.memberships TO $platform_role$;

GRANT UPDATE(role) ON TABLE organizations.memberships TO $platform_role$;

GRANT UPDATE(updated_at) ON TABLE organizations.memberships TO $platform_role$;

GRANT UPDATE(version) ON TABLE organizations.memberships TO $platform_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE organizations.organizations TO $app_role$;
GRANT SELECT ON TABLE organizations.organizations TO $platform_role$;

GRANT UPDATE(status) ON TABLE organizations.organizations TO $platform_role$;

GRANT UPDATE(updated_at) ON TABLE organizations.organizations TO $platform_role$;

GRANT UPDATE(version) ON TABLE organizations.organizations TO $platform_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE organizations.ownership_transfers TO $app_role$;
GRANT SELECT ON TABLE organizations.ownership_transfers TO $platform_role$;

GRANT SELECT,INSERT,UPDATE ON TABLE organizations.public_pages TO $app_role$;
GRANT SELECT ON TABLE organizations.public_pages TO $platform_role$;

GRANT SELECT,INSERT ON TABLE people.consents TO $app_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE people.contact_points TO $app_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE people.duplicate_candidates TO $app_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE people.people TO $app_role$;

GRANT SELECT(organization_id) ON TABLE people.people TO $platform_role$;

GRANT SELECT(id) ON TABLE people.people TO $platform_role$;

GRANT SELECT(display_name) ON TABLE people.people TO $platform_role$;

GRANT SELECT(status) ON TABLE people.people TO $platform_role$;

GRANT SELECT(membership_id) ON TABLE people.people TO $platform_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE people.person_notes TO $app_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE people.person_relationships TO $app_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE people.person_tags TO $app_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE people.tags TO $app_role$;

GRANT SELECT,INSERT ON TABLE platform_admin.operator_notes TO $platform_role$;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE platform_admin.operators TO $platform_role$;

GRANT SELECT,INSERT ON TABLE platform_admin.tripwires TO $platform_role$;

-- Seed data ----------------------------------------------------------------

-- The four system roles every organization has (docs/27 section 3.2); ids are fixed (SystemRoles in code).
INSERT INTO authz.roles (id, organization_id, key, display_name, is_system, created_at, updated_at) VALUES
    ('00000000-0000-7000-8000-000000000001', NULL, 'owner', 'בעלים', true, now(), now()),
    ('00000000-0000-7000-8000-000000000002', NULL, 'admin', 'מנהל', true, now(), now()),
    ('00000000-0000-7000-8000-000000000003', NULL, 'staff', 'צוות', true, now(), now()),
    ('00000000-0000-7000-8000-000000000004', NULL, 'client', 'מתאמן', true, now(), now());

-- Their permissions, the same sets as SystemRoles in Permissions.cs.

INSERT INTO authz.role_permissions (role_id, permission_key)
SELECT '00000000-0000-7000-8000-000000000001', permission_key FROM unnest(ARRAY[
    'audit.view', 'billing.manage', 'billing.view', 'consent.manage',
    'marketing.publish', 'marketplace.page.edit', 'members.invite.admin', 'members.invite.staff',
    'members.manage', 'members.view', 'organization.settings.manage', 'organization.view',
    'ownership.transfer', 'people.erase', 'people.export', 'people.import',
    'people.manage', 'people.merge', 'people.notes.manage', 'people.notes.moderate',
    'people.notes.view', 'people.tags.manage', 'people.view', 'reports.view',
    'roles.manage'
]) AS permission_key;

INSERT INTO authz.role_permissions (role_id, permission_key)
SELECT '00000000-0000-7000-8000-000000000002', permission_key FROM unnest(ARRAY[
    'audit.view', 'billing.view', 'consent.manage', 'marketing.publish',
    'members.invite.staff', 'members.manage', 'members.view', 'organization.settings.manage',
    'organization.view', 'people.export', 'people.import', 'people.manage',
    'people.merge', 'people.notes.manage', 'people.notes.moderate', 'people.notes.view',
    'people.tags.manage', 'people.view', 'reports.view'
]) AS permission_key;

INSERT INTO authz.role_permissions (role_id, permission_key)
SELECT '00000000-0000-7000-8000-000000000003', permission_key FROM unnest(ARRAY[
    'members.view', 'organization.view', 'people.manage', 'people.notes.manage',
    'people.notes.view', 'people.view'
]) AS permission_key;

INSERT INTO authz.role_permissions (role_id, permission_key)
SELECT '00000000-0000-7000-8000-000000000004', permission_key FROM unnest(ARRAY[
    'organization.view'
]) AS permission_key;

-- The pilot plan (docs/28 section 4): free, not public, staff limit only.
INSERT INTO billing.plans (id, key, display_name, created_at) VALUES
    ('00000000-0000-7000-8000-0000000000b1', 'pilot', 'פיילוט', now());
INSERT INTO billing.plan_versions (id, plan_id, version, price_minor, currency, interval, is_public, created_at) VALUES
    ('00000000-0000-7000-8000-0000000000b2', '00000000-0000-7000-8000-0000000000b1', 1, 0, 'ILS', 'month', false, now());
INSERT INTO billing.plan_entitlements (plan_version_id, key, value) VALUES
    ('00000000-0000-7000-8000-0000000000b2', 'staff.max', '10');

-- Launch trades and cities (docs/52 section 3, decision P-4).
INSERT INTO marketplace.trades (id, slug, name_he, licensed, position) VALUES
    ('00000000-0000-7000-8000-00000000c001', 'mizug-avir', 'מיזוג אוויר', false, 1),
    ('00000000-0000-7000-8000-00000000c002', 'instalator', 'אינסטלציה', false, 2),
    ('00000000-0000-7000-8000-00000000c003', 'chashmal', 'חשמל', true, 3);
INSERT INTO marketplace.cities (id, slug, name_he, area_slug, position) VALUES
    ('00000000-0000-7000-8000-00000000d001', 'raanana', 'רעננה', 'sharon', 1),
    ('00000000-0000-7000-8000-00000000d002', 'kfar-saba', 'כפר סבא', 'sharon', 2),
    ('00000000-0000-7000-8000-00000000d003', 'hod-hasharon', 'הוד השרון', 'sharon', 3),
    ('00000000-0000-7000-8000-00000000d004', 'herzliya', 'הרצליה', 'sharon', 4);

SET LOCAL check_function_bodies = true;
