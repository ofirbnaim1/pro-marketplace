-- Inquiries and the chat between a customer and one business (docs/56 section 1, docs/51 journey 2.1, task M-5).
--
-- - An inquiry belongs to the business's tenant (organization_id) and to one customer account. The customer chose
--   this one business (P-2): there is no routing and no copy to another business.
-- - Row-level security for the app role, as people.people does (0005): a tenant route sees its tenant's rows, and an
--   account route sees the caller's own inquiries across businesses through customer_account_id, without switching
--   tenant contexts. Writes always run inside the business's tenant. The business-side code always names its tenant
--   in its statements as well, so a staff member who is also a customer elsewhere never sees those in the inbox.
-- - On the first inquiry the customer becomes a person of the business (source 'inquiry'): the business may now see
--   the customer's name and contact (rule R-6), and the docs/30 notification pipeline can address the customer.
-- - Account deletion keeps the business's record of the conversation but drops the link to the account (SET NULL),
--   like the people row; organization removal (0023) deletes it with the tenant.
-- - Read receipts are two timestamps per inquiry: a side has read every message of the other side written up to it.

ALTER TABLE people.people DROP CONSTRAINT IF EXISTS people_source_check;
ALTER TABLE people.people ADD CONSTRAINT people_source_check
    CHECK (source IN ('organization_created', 'join_link', 'invitation', 'staff_created', 'import', 'inquiry'));

ALTER TABLE notifications.requests DROP CONSTRAINT IF EXISTS requests_subject_type_check;
ALTER TABLE notifications.requests ADD CONSTRAINT requests_subject_type_check
    CHECK (subject_type IN ('booking', 'session', 'pass', 'session_message', 'announcement', 'person', 'inquiry'));

CREATE TABLE marketplace.inquiries (
    organization_id     uuid NOT NULL REFERENCES marketplace.businesses (organization_id),
    id                  uuid NOT NULL,
    customer_account_id uuid REFERENCES identity.user_accounts (id) ON DELETE SET NULL,
    customer_person_id  uuid NOT NULL,
    trade_id            uuid NOT NULL REFERENCES marketplace.trades (id),
    city_id             uuid NOT NULL REFERENCES marketplace.cities (id),
    description         text NOT NULL CHECK (length(description) BETWEEN 10 AND 1500),
    urgency             text NOT NULL CHECK (urgency IN ('today', 'this_week', 'flexible')),
    preferred_time      text CHECK (length(preferred_time) BETWEEN 1 AND 80),
    neighbourhood       text CHECK (length(neighbourhood) BETWEEN 1 AND 80),
    status              text NOT NULL DEFAULT 'new'
        CHECK (status IN ('new', 'contacted', 'quoted', 'won', 'lost', 'closed')),
    first_reply_at      timestamptz,
    last_message_at     timestamptz NOT NULL,
    customer_read_at    timestamptz NOT NULL,
    business_read_at    timestamptz,
    -- When the business marked the job done ('won'); docs/51 journey 2.1 step 7 asks for a review seven days later.
    done_at             timestamptz,
    closed_at           timestamptz,
    created_at          timestamptz NOT NULL,
    updated_at          timestamptz NOT NULL,
    PRIMARY KEY (organization_id, id),
    FOREIGN KEY (organization_id, customer_person_id) REFERENCES people.people (organization_id, id)
);
CREATE INDEX ix_inquiries_business ON marketplace.inquiries (organization_id, last_message_at DESC);
CREATE INDEX ix_inquiries_customer ON marketplace.inquiries (customer_account_id, last_message_at DESC)
    WHERE customer_account_id IS NOT NULL;

CREATE TABLE marketplace.inquiry_messages (
    organization_id   uuid NOT NULL,
    inquiry_id        uuid NOT NULL,
    id                uuid NOT NULL,
    author            text NOT NULL CHECK (author IN ('customer', 'business')),
    author_account_id uuid REFERENCES identity.user_accounts (id) ON DELETE SET NULL,
    body              text CHECK (length(body) BETWEEN 1 AND 2000),
    media_id          uuid,
    created_at        timestamptz NOT NULL,
    PRIMARY KEY (organization_id, inquiry_id, id),
    FOREIGN KEY (organization_id, inquiry_id) REFERENCES marketplace.inquiries (organization_id, id),
    CHECK (body IS NOT NULL OR media_id IS NOT NULL)
);
CREATE INDEX ix_inquiry_messages_time ON marketplace.inquiry_messages (organization_id, inquiry_id, created_at);

ALTER TABLE marketplace.inquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.inquiry_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY inquiries_app_select ON marketplace.inquiries FOR SELECT TO $app_role$
USING (
    organization_id = nullif(current_setting('app.organization_id', true), '')::uuid
    OR customer_account_id = nullif(current_setting('app.user_account_id', true), '')::uuid
);
CREATE POLICY inquiries_app_insert ON marketplace.inquiries FOR INSERT TO $app_role$
WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);
CREATE POLICY inquiries_app_update ON marketplace.inquiries FOR UPDATE TO $app_role$
USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid)
WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);

CREATE POLICY inquiry_messages_app_select ON marketplace.inquiry_messages FOR SELECT TO $app_role$
USING (
    organization_id = nullif(current_setting('app.organization_id', true), '')::uuid
    OR EXISTS (
        SELECT 1 FROM marketplace.inquiries i
        WHERE i.organization_id = inquiry_messages.organization_id
          AND i.id = inquiry_messages.inquiry_id
          AND i.customer_account_id = nullif(current_setting('app.user_account_id', true), '')::uuid)
);
CREATE POLICY inquiry_messages_app_insert ON marketplace.inquiry_messages FOR INSERT TO $app_role$
WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);

-- Messages are never edited or deleted by the app; inquiries are never deleted by the app.
GRANT SELECT, INSERT, UPDATE ON marketplace.inquiries TO $app_role$;
GRANT SELECT, INSERT ON marketplace.inquiry_messages TO $app_role$;

-- inquiries.manage (docs/51 section 3.2): reading and answering the business's inquiries. Owner, admin and staff.
INSERT INTO authz.role_permissions (role_id, permission_key) VALUES
    ('00000000-0000-7000-8000-000000000001'::uuid, 'inquiries.manage'),
    ('00000000-0000-7000-8000-000000000002'::uuid, 'inquiries.manage'),
    ('00000000-0000-7000-8000-000000000003'::uuid, 'inquiries.manage');
