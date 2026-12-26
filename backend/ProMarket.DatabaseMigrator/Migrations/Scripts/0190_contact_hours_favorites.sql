-- Three things customers ask a directory for (competitor gaps): a way to call, opening hours with an emergency flag,
-- and a list of saved businesses.
--
-- 1. Business contact phone. The owner enters a phone number for the business and chooses whether the public page shows
--    it (`show_phone`, off by default). Rule R-6 protects the CUSTOMER's phone from the business; this is the business's
--    own number, which a business publishes anywhere it advertises, so showing it is the owner's choice and nothing else.
--    The number is stored as E.164 (+972...), validated by the service and by the CHECK below. Clicks on "call" and
--    "WhatsApp" are counted in contact_events without any personal data (no address, no account): only the business,
--    the kind of click and the time.
-- 2. Opening hours and emergency service. `business_hours` holds the weekly ranges (weekday 0 = Sunday ... 6 = Saturday,
--    minutes from midnight, local time Asia/Jerusalem; several ranges a day; a day without rows is closed).
--    `emergency_24_7` is the owner's "24/7 emergency service" flag. The directory row copies the flag
--    (directory_entries.emergency) so the search filters it with the other columns; "open now" is computed from the
--    hours when a search asks for it.
-- 3. Favorites. An account-level table: one row per (account, business), row-level security on the account like the
--    account's notification rows (0130). organization_id is a column, so platform_admin.delete_organization (0023)
--    removes a removed business from every list; the account's foreign key removes the list with the account.

-- 1 and 2: the business row.
ALTER TABLE marketplace.businesses
    ADD COLUMN contact_phone text,
    ADD COLUMN show_phone boolean NOT NULL DEFAULT false,
    ADD COLUMN emergency_24_7 boolean NOT NULL DEFAULT false,
    ADD CONSTRAINT businesses_contact_phone_check CHECK (contact_phone IS NULL OR contact_phone ~ '^\+972[0-9]{8,9}$'),
    ADD CONSTRAINT businesses_show_phone_check CHECK (NOT show_phone OR contact_phone IS NOT NULL);

ALTER TABLE marketplace.directory_entries ADD COLUMN emergency boolean NOT NULL DEFAULT false;
CREATE INDEX ix_directory_entries_emergency ON marketplace.directory_entries (rank_score DESC, slug) WHERE emergency;

-- 2: the weekly ranges.
CREATE TABLE marketplace.business_hours (
    organization_id uuid NOT NULL REFERENCES marketplace.businesses (organization_id),
    weekday         smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
    opens_minute    smallint NOT NULL CHECK (opens_minute BETWEEN 0 AND 1439),
    closes_minute   smallint NOT NULL CHECK (closes_minute BETWEEN 1 AND 1440),
    PRIMARY KEY (organization_id, weekday, opens_minute),
    CHECK (closes_minute > opens_minute)
);

ALTER TABLE marketplace.business_hours ENABLE ROW LEVEL SECURITY;
CREATE POLICY business_hours_app ON marketplace.business_hours TO $app_role$
USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid)
WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);
-- The anonymous directory and public page read the hours as the platform role (public fields only).
CREATE POLICY business_hours_platform ON marketplace.business_hours TO $platform_role$ USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON marketplace.business_hours TO $app_role$;
GRANT SELECT ON marketplace.business_hours TO $platform_role$;

-- 1: anonymous contact clicks.
CREATE TABLE marketplace.contact_events (
    organization_id uuid NOT NULL REFERENCES marketplace.businesses (organization_id),
    id              uuid NOT NULL,
    kind            text NOT NULL CHECK (kind IN ('call', 'whatsapp')),
    occurred_at     timestamptz NOT NULL,
    PRIMARY KEY (organization_id, id)
);
CREATE INDEX ix_contact_events_time ON marketplace.contact_events (organization_id, occurred_at DESC);
CREATE INDEX ix_contact_events_retention ON marketplace.contact_events (occurred_at);

ALTER TABLE marketplace.contact_events ENABLE ROW LEVEL SECURITY;
-- The owner reads its own counts; nothing writes as the app role.
CREATE POLICY contact_events_app_select ON marketplace.contact_events FOR SELECT TO $app_role$
USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);
-- The anonymous route writes as the platform role, and the daily run deletes old rows.
CREATE POLICY contact_events_platform ON marketplace.contact_events TO $platform_role$ USING (true) WITH CHECK (true);
GRANT SELECT ON marketplace.contact_events TO $app_role$;
GRANT SELECT, INSERT, DELETE ON marketplace.contact_events TO $platform_role$;

-- 3: favorites.
CREATE TABLE marketplace.favorites (
    user_account_id uuid NOT NULL REFERENCES identity.user_accounts (id) ON DELETE CASCADE,
    organization_id uuid NOT NULL REFERENCES marketplace.businesses (organization_id),
    created_at      timestamptz NOT NULL,
    PRIMARY KEY (user_account_id, organization_id)
);
CREATE INDEX ix_favorites_business ON marketplace.favorites (organization_id);

ALTER TABLE marketplace.favorites ENABLE ROW LEVEL SECURITY;
CREATE POLICY favorites_app ON marketplace.favorites TO $app_role$
USING (user_account_id = nullif(current_setting('app.user_account_id', true), '')::uuid)
WITH CHECK (user_account_id = nullif(current_setting('app.user_account_id', true), '')::uuid);
GRANT SELECT, INSERT, DELETE ON marketplace.favorites TO $app_role$;
