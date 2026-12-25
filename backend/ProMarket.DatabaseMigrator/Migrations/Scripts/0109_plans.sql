-- ProMarket plans, the lead guarantee and the payment provider adapter (docs/53, task M-9, decision D-4).
--
-- - The four ProMarket plans replace Tempo's free `pilot` plan: `trial` (ILS 0 for 30 days, not sold), `founders`
--   (ILS 49, price locked, at most 50 per area), `pro` (ILS 69) and `team` (ILS 129). Prices are agorot, VAT included
--   (R-8). Every live subscription on `pilot` moves to a 30-day `trial` from now, and the pilot plan goes.
-- - The payment provider is an adapter (Modules/Billing/Providers): `fake` (a simulated hosted page, used in
--   development and tests), and `grow` / `payplus` written but disabled until D-4 is decided. `manual` means no
--   provider: an operator records payments. Card data never reaches ProMarket: an account keeps the provider's
--   customer and payment-method references and the card's last four digits only.
-- - Writes to subscriptions, checkouts, invoices, credits and the webhook inbox run as the platform role (the API
--   checks the caller's permission first; the daily job and webhooks have no tenant). The app role reads its tenant's
--   rows under row-level security. The webhook inbox is platform-only.
-- - `billing.invoices` is the history of charges and credits shown to the owner. ProMarket issues no tax documents
--   (docs/53 section 5): `document_number` and `document_url` are the provider's (its invoicing service's) document.

-- Plans ------------------------------------------------------------------------------------------------------------

INSERT INTO billing.plans (id, key, display_name, created_at) VALUES
    ('00000000-0000-7000-8000-0000000000b3', 'trial', 'חודש ניסיון', now()),
    ('00000000-0000-7000-8000-0000000000b5', 'founders', 'מייסדים', now()),
    ('00000000-0000-7000-8000-0000000000b7', 'pro', 'מקצועי', now()),
    ('00000000-0000-7000-8000-0000000000b9', 'team', 'צוות', now());

INSERT INTO billing.plan_versions (id, plan_id, version, price_minor, currency, interval, is_public, created_at) VALUES
    ('00000000-0000-7000-8000-0000000000b4', '00000000-0000-7000-8000-0000000000b3', 1, 0, 'ILS', 'month', false, now()),
    ('00000000-0000-7000-8000-0000000000b6', '00000000-0000-7000-8000-0000000000b5', 1, 4900, 'ILS', 'month', true, now()),
    ('00000000-0000-7000-8000-0000000000b8', '00000000-0000-7000-8000-0000000000b7', 1, 6900, 'ILS', 'month', true, now()),
    ('00000000-0000-7000-8000-0000000000ba', '00000000-0000-7000-8000-0000000000b9', 1, 12900, 'ILS', 'month', true, now());

-- docs/53 section 2. `staff.max` counts the owner too (docs/28 section 5.2): an owner and two helpers on every plan
-- but Team, which adds five staff. `areas.max` counts service areas.
INSERT INTO billing.plan_entitlements (plan_version_id, key, value)
SELECT v.id, e.key, e.value::jsonb
FROM (VALUES
    ('00000000-0000-7000-8000-0000000000b4'::uuid, 20, 3, 1, false),
    ('00000000-0000-7000-8000-0000000000b6'::uuid, 100, 3, 1, true),
    ('00000000-0000-7000-8000-0000000000b8'::uuid, 100, 3, 1, false),
    ('00000000-0000-7000-8000-0000000000ba'::uuid, 100, 6, 3, false)
) AS v (id, review_requests, staff, areas, locked)
CROSS JOIN LATERAL (VALUES
    ('directory.listed', 'true'),
    ('inquiries.enabled', 'true'),
    ('reviews.enabled', 'true'),
    ('review_requests.max', v.review_requests::text),
    ('report.monthly', 'true'),
    ('staff.max', v.staff::text),
    ('areas.max', v.areas::text),
    ('price.locked', v.locked::text)
) AS e (key, value);

-- Every live pilot subscription starts a 30-day trial now (there are no paying businesses yet).
INSERT INTO billing.subscription_events (organization_id, id, subscription_id, from_state, to_state, cause, actor_type, occurred_at, data)
SELECT organization_id, gen_random_uuid(), id, state, 'trialing', 'plans_replaced', 'system', now(), '{"from":"pilot","to":"trial"}'::jsonb
FROM billing.subscriptions
WHERE plan_version_id = '00000000-0000-7000-8000-0000000000b2' AND state <> 'canceled';

UPDATE billing.subscriptions
SET plan_version_id = '00000000-0000-7000-8000-0000000000b4', state = 'trialing', trial_ends_at = now() + interval '30 days',
    current_period_start = now(), current_period_end = now() + interval '30 days', updated_at = now(), version = version + 1
WHERE plan_version_id = '00000000-0000-7000-8000-0000000000b2' AND state <> 'canceled';
UPDATE billing.subscriptions SET plan_version_id = '00000000-0000-7000-8000-0000000000b4'
WHERE plan_version_id = '00000000-0000-7000-8000-0000000000b2';

DELETE FROM billing.plan_entitlements WHERE plan_version_id = '00000000-0000-7000-8000-0000000000b2';
DELETE FROM billing.plan_versions WHERE id = '00000000-0000-7000-8000-0000000000b2';
DELETE FROM billing.plans WHERE id = '00000000-0000-7000-8000-0000000000b1';

-- Accounts and subscriptions -----------------------------------------------------------------------------------------

ALTER TABLE billing.billing_accounts DROP CONSTRAINT billing_accounts_provider_check;
ALTER TABLE billing.billing_accounts ADD CONSTRAINT billing_accounts_provider_check
    CHECK (provider IN ('manual', 'fake', 'grow', 'payplus'));
ALTER TABLE billing.billing_accounts
    ADD COLUMN provider_customer_ref text CHECK (length(provider_customer_ref) <= 200),
    ADD COLUMN payment_method_ref text CHECK (length(payment_method_ref) <= 200);
ALTER TABLE billing.billing_accounts ADD CONSTRAINT billing_accounts_card_last4_check CHECK (card_last4 ~ '^[0-9]{4}$');

ALTER TABLE billing.subscriptions
    -- A downgrade waits for the end of the paid month (docs/53 section 3).
    ADD COLUMN pending_plan_version_id uuid REFERENCES billing.plan_versions (id),
    ADD COLUMN provider_subscription_ref text CHECK (length(provider_subscription_ref) <= 200),
    -- Renewal retries while past_due (docs/28 B-5: 3 retries within the 7 days).
    ADD COLUMN retry_count smallint NOT NULL DEFAULT 0 CHECK (retry_count BETWEEN 0 AND 10),
    ADD COLUMN next_retry_at timestamptz,
    ADD COLUMN restricted_at timestamptz,
    ADD COLUMN canceled_at timestamptz;

GRANT UPDATE (provider, provider_customer_ref, payment_method_ref, card_last4, updated_at, version)
    ON billing.billing_accounts TO $platform_role$;
DROP POLICY billing_accounts_platform ON billing.billing_accounts;
CREATE POLICY billing_accounts_platform ON billing.billing_accounts TO $platform_role$ USING (true) WITH CHECK (true);

-- Checkout sessions: one hosted payment page each --------------------------------------------------------------------

CREATE TABLE billing.checkout_sessions (
    organization_id      uuid NOT NULL REFERENCES organizations.organizations (id),
    id                   uuid NOT NULL,
    plan_version_id      uuid NOT NULL REFERENCES billing.plan_versions (id),
    provider             text NOT NULL CHECK (provider IN ('fake', 'grow', 'payplus')),
    provider_session_ref text NOT NULL CHECK (length(provider_session_ref) BETWEEN 1 AND 200),
    amount_minor         bigint NOT NULL CHECK (amount_minor >= 0),
    currency             char(3) NOT NULL DEFAULT 'ILS',
    status               text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'succeeded', 'failed', 'canceled', 'expired')),
    created_by           uuid NOT NULL,
    created_at           timestamptz NOT NULL,
    expires_at           timestamptz NOT NULL,
    completed_at         timestamptz,
    PRIMARY KEY (organization_id, id),
    UNIQUE (provider, provider_session_ref)
);

-- Invoices: the payment history (charges, failures and credited months) --------------------------------------------

CREATE SEQUENCE billing.invoice_number_seq START 1001;

CREATE TABLE billing.invoices (
    organization_id      uuid NOT NULL REFERENCES organizations.organizations (id),
    id                   uuid NOT NULL,
    number               bigint NOT NULL DEFAULT nextval('billing.invoice_number_seq') UNIQUE,
    subscription_id      uuid NOT NULL,
    plan_version_id      uuid NOT NULL REFERENCES billing.plan_versions (id),
    kind                 text NOT NULL CHECK (kind IN ('subscription', 'proration', 'credit', 'manual')),
    status               text NOT NULL CHECK (status IN ('paid', 'failed', 'credited')),
    amount_minor         bigint NOT NULL CHECK (amount_minor >= 0),
    currency             char(3) NOT NULL DEFAULT 'ILS',
    period_start         timestamptz,
    period_end           timestamptz,
    provider             text NOT NULL CHECK (provider IN ('manual', 'fake', 'grow', 'payplus')),
    provider_payment_ref text CHECK (length(provider_payment_ref) <= 200),
    document_number      text CHECK (length(document_number) <= 100),
    document_url         text CHECK (length(document_url) <= 2000),
    failure_code         text CHECK (length(failure_code) <= 100),
    created_at           timestamptz NOT NULL,
    PRIMARY KEY (organization_id, id),
    FOREIGN KEY (organization_id, subscription_id) REFERENCES billing.subscriptions (organization_id, id)
);
CREATE INDEX ix_invoices_business ON billing.invoices (organization_id, created_at DESC);

-- Credits: a free month from the lead guarantee or from an operator (docs/53 section 4) ----------------------------

CREATE TABLE billing.credits (
    organization_id     uuid NOT NULL REFERENCES organizations.organizations (id),
    id                  uuid NOT NULL,
    reason              text NOT NULL CHECK (reason IN ('lead_guarantee', 'operator')),
    -- The period that had no inquiry (lead guarantee): one credit per period, however often the job runs.
    source_period_start timestamptz,
    source_period_end   timestamptz,
    note                text CHECK (length(note) BETWEEN 1 AND 500),
    created_by_operator uuid,
    created_at          timestamptz NOT NULL,
    applied_at          timestamptz,
    applied_invoice_id  uuid,
    PRIMARY KEY (organization_id, id),
    CHECK (reason <> 'lead_guarantee' OR source_period_end IS NOT NULL),
    CHECK (reason <> 'operator' OR created_by_operator IS NOT NULL)
);
CREATE UNIQUE INDEX ux_credits_lead_guarantee ON billing.credits (organization_id, source_period_end) WHERE reason = 'lead_guarantee';

-- Webhook inbox: idempotent by the provider's event id (docs/28 section 6.2) ----------------------------------------

CREATE TABLE billing.webhook_inbox (
    id                uuid PRIMARY KEY,
    provider          text NOT NULL CHECK (provider IN ('fake', 'grow', 'payplus')),
    provider_event_id text NOT NULL CHECK (length(provider_event_id) BETWEEN 1 AND 200),
    event_type        text NOT NULL CHECK (length(event_type) BETWEEN 1 AND 100),
    received_at       timestamptz NOT NULL,
    payload           jsonb NOT NULL,
    processed_at      timestamptz,
    error             text CHECK (length(error) <= 500),
    UNIQUE (provider, provider_event_id)
);

-- Row-level security and grants ------------------------------------------------------------------------------------

ALTER TABLE billing.checkout_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing.credits ENABLE ROW LEVEL SECURITY;

CREATE POLICY checkout_sessions_app ON billing.checkout_sessions FOR SELECT TO $app_role$
USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);
CREATE POLICY checkout_sessions_platform ON billing.checkout_sessions TO $platform_role$ USING (true) WITH CHECK (true);
CREATE POLICY invoices_app ON billing.invoices FOR SELECT TO $app_role$
USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);
CREATE POLICY invoices_platform ON billing.invoices TO $platform_role$ USING (true) WITH CHECK (true);
CREATE POLICY credits_app ON billing.credits FOR SELECT TO $app_role$
USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);
CREATE POLICY credits_platform ON billing.credits TO $platform_role$ USING (true) WITH CHECK (true);

GRANT SELECT ON billing.checkout_sessions, billing.invoices, billing.credits TO $app_role$;
GRANT SELECT, INSERT ON billing.checkout_sessions, billing.invoices, billing.credits, billing.webhook_inbox TO $platform_role$;
GRANT UPDATE (status, completed_at) ON billing.checkout_sessions TO $platform_role$;
GRANT UPDATE (applied_at, applied_invoice_id) ON billing.credits TO $platform_role$;
GRANT UPDATE (processed_at, error) ON billing.webhook_inbox TO $platform_role$;
GRANT USAGE ON SEQUENCE billing.invoice_number_seq TO $platform_role$;

-- A subscription change recomputes rule R-1 on the business, as the platform role (docs/53 section 3).
GRANT UPDATE (listed) ON marketplace.businesses TO $platform_role$;
-- The lead-guarantee notice to the owner goes to the in-app inbox.
GRANT INSERT ON notifications.inbox_items TO $platform_role$;

-- The lead guarantee counts a business's inquiries (task M-5's table) from the daily job, which runs as the platform
-- role. Only when that table is there; without the grant the job makes no guarantee decision at all.
DO $$
BEGIN
    IF to_regclass('marketplace.inquiries') IS NOT NULL THEN
        GRANT SELECT (organization_id, trade_id, city_id, created_at) ON marketplace.inquiries TO $platform_role$;
        CREATE POLICY inquiries_platform_count ON marketplace.inquiries FOR SELECT TO $platform_role$ USING (true);
    END IF;
END
$$;
