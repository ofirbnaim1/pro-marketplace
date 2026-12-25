-- The WhatsApp notification channel (docs/58 task M-7, docs/56 section 2.1): marketplace notices (a new inquiry to
-- the business, a reply to the customer, a review request to the customer) as approved Meta utility templates.
-- Real sending stays off until the owner approves the cost (decision D-5); this migration only makes room for it.
--
-- 1. notifications.whatsapp_consents: one row per account, its current opt-in (WhatsApp requires the person's
--    opt-in before a business sends templates). The row names the number that consented: a later phone change
--    voids it until the person opts in again. Customers opt in on the contact form or in their notification
--    settings; professionals in the console's notification settings. No row = never asked = no WhatsApp.
-- 2. notifications.whatsapp_consent_events: every grant and withdrawal with its time, source and wording version,
--    append-only, as the proof of consent. Both go with the account (ON DELETE CASCADE).
-- 3. notifications.whatsapp_messages: one row per template handed to Meta, keyed by its delivery line, with Meta's
--    message id (wamid) for the delivery-status webhook, and the account it went to (for the per-recipient limits).
--    Never the number, never the words.
-- 4. Two new skip reasons on delivery lines: `rate_limited` (the WhatsApp limits of docs/56 section 2.1) and
--    `other_channel` (push not sent because WhatsApp delivered the same notice).

CREATE TABLE notifications.whatsapp_consents (
    user_account_id uuid NOT NULL,
    phone_e164 text NOT NULL,
    state text NOT NULL,
    source text NOT NULL,
    text_version text NOT NULL,
    granted_at timestamp with time zone NOT NULL,
    withdrawn_at timestamp with time zone,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT whatsapp_consents_pkey PRIMARY KEY (user_account_id),
    CONSTRAINT whatsapp_consents_account_fkey FOREIGN KEY (user_account_id) REFERENCES identity.user_accounts(id) ON DELETE CASCADE,
    CONSTRAINT whatsapp_consents_phone_check CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
    CONSTRAINT whatsapp_consents_state_check CHECK (state = ANY (ARRAY['granted'::text, 'withdrawn'::text])),
    CONSTRAINT whatsapp_consents_source_check CHECK (source = ANY (ARRAY['contact_form'::text, 'customer_settings'::text, 'console_settings'::text, 'whatsapp_reply'::text])),
    CONSTRAINT whatsapp_consents_text_version_check CHECK (text_version ~ '^[a-z0-9_.-]{1,40}$'),
    CONSTRAINT whatsapp_consents_withdrawn_check CHECK ((state = 'withdrawn') = (withdrawn_at IS NOT NULL))
);

CREATE INDEX ix_whatsapp_consents_phone ON notifications.whatsapp_consents USING btree (phone_e164) WHERE state = 'granted';

CREATE TABLE notifications.whatsapp_consent_events (
    id uuid NOT NULL,
    user_account_id uuid NOT NULL,
    phone_e164 text NOT NULL,
    state text NOT NULL,
    source text NOT NULL,
    text_version text NOT NULL,
    occurred_at timestamp with time zone NOT NULL,
    CONSTRAINT whatsapp_consent_events_pkey PRIMARY KEY (id),
    CONSTRAINT whatsapp_consent_events_account_fkey FOREIGN KEY (user_account_id) REFERENCES identity.user_accounts(id) ON DELETE CASCADE,
    CONSTRAINT whatsapp_consent_events_phone_check CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
    CONSTRAINT whatsapp_consent_events_state_check CHECK (state = ANY (ARRAY['granted'::text, 'withdrawn'::text])),
    CONSTRAINT whatsapp_consent_events_source_check CHECK (source = ANY (ARRAY['contact_form'::text, 'customer_settings'::text, 'console_settings'::text, 'whatsapp_reply'::text])),
    CONSTRAINT whatsapp_consent_events_text_version_check CHECK (text_version ~ '^[a-z0-9_.-]{1,40}$')
);

CREATE INDEX ix_whatsapp_consent_events_account ON notifications.whatsapp_consent_events USING btree (user_account_id, occurred_at DESC);

CREATE TABLE notifications.whatsapp_messages (
    organization_id uuid NOT NULL,
    delivery_id uuid NOT NULL,
    user_account_id uuid,
    template text NOT NULL,
    wamid text,
    status text NOT NULL,
    error_code text,
    created_at timestamp with time zone NOT NULL,
    status_at timestamp with time zone NOT NULL,
    CONSTRAINT whatsapp_messages_pkey PRIMARY KEY (organization_id, delivery_id),
    CONSTRAINT whatsapp_messages_organization_fkey FOREIGN KEY (organization_id) REFERENCES organizations.organizations(id) ON DELETE CASCADE,
    CONSTRAINT whatsapp_messages_account_fkey FOREIGN KEY (user_account_id) REFERENCES identity.user_accounts(id) ON DELETE SET NULL,
    CONSTRAINT whatsapp_messages_template_check CHECK (template ~ '^[a-z0-9_]{1,100}$'),
    CONSTRAINT whatsapp_messages_wamid_check CHECK (length(wamid) <= 200),
    CONSTRAINT whatsapp_messages_status_check CHECK (status = ANY (ARRAY['sending'::text, 'sent'::text, 'delivered'::text, 'read'::text, 'failed'::text])),
    CONSTRAINT whatsapp_messages_error_code_check CHECK (length(error_code) <= 60)
);

CREATE UNIQUE INDEX ux_whatsapp_messages_wamid ON notifications.whatsapp_messages USING btree (wamid) WHERE wamid IS NOT NULL;
CREATE INDEX ix_whatsapp_messages_account ON notifications.whatsapp_messages USING btree (user_account_id, created_at);
CREATE INDEX ix_whatsapp_messages_created ON notifications.whatsapp_messages USING btree (created_at);

ALTER TABLE notifications.deliveries DROP CONSTRAINT deliveries_skip_reason_check;
ALTER TABLE notifications.deliveries ADD CONSTRAINT deliveries_skip_reason_check
    CHECK (skip_reason = ANY (ARRAY['preference_off'::text, 'quiet_hours'::text, 'no_subscription'::text, 'undeliverable'::text,
                                    'no_consent'::text, 'channel_unavailable'::text, 'rate_limited'::text, 'other_channel'::text]));

-- The account's own rows for the API (the caller's account only); the worker and the webhook work as the platform role.
ALTER TABLE notifications.whatsapp_consents ENABLE ROW LEVEL SECURITY;
CREATE POLICY whatsapp_consents_app ON notifications.whatsapp_consents TO $app_role$
    USING (user_account_id = nullif(current_setting('app.user_account_id', true), '')::uuid)
    WITH CHECK (user_account_id = nullif(current_setting('app.user_account_id', true), '')::uuid);
CREATE POLICY whatsapp_consents_platform ON notifications.whatsapp_consents TO $platform_role$ USING (true) WITH CHECK (true);

ALTER TABLE notifications.whatsapp_consent_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY whatsapp_consent_events_app ON notifications.whatsapp_consent_events TO $app_role$
    USING (user_account_id = nullif(current_setting('app.user_account_id', true), '')::uuid)
    WITH CHECK (user_account_id = nullif(current_setting('app.user_account_id', true), '')::uuid);
CREATE POLICY whatsapp_consent_events_platform ON notifications.whatsapp_consent_events TO $platform_role$ USING (true) WITH CHECK (true);

ALTER TABLE notifications.whatsapp_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY whatsapp_messages_platform ON notifications.whatsapp_messages TO $platform_role$ USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE ON TABLE notifications.whatsapp_consents TO $app_role$;
GRANT SELECT, INSERT ON TABLE notifications.whatsapp_consent_events TO $app_role$;

GRANT SELECT ON TABLE notifications.whatsapp_consents TO $platform_role$;
-- A "STOP" reply on WhatsApp withdraws the consent of the accounts with that number (docs/56 section 2.1).
GRANT UPDATE (state, source, withdrawn_at, updated_at) ON TABLE notifications.whatsapp_consents TO $platform_role$;
-- The webhook appends the withdrawal event; it never reads the history.
GRANT INSERT ON TABLE notifications.whatsapp_consent_events TO $platform_role$;
GRANT SELECT, INSERT, DELETE ON TABLE notifications.whatsapp_messages TO $platform_role$;
GRANT UPDATE (wamid, status, error_code, status_at) ON TABLE notifications.whatsapp_messages TO $platform_role$;

-- The delivery job finds the account of a staff member's person through the membership, and the template's values.
GRANT SELECT (user_account_id) ON TABLE organizations.memberships TO $platform_role$;
