-- Complaints about a job and the "licensed" (מורשה) badge (task TRUST-1; docs/55 sections 9 and 10, docs/56 section 5).
--
-- 1. Complaints. A customer who contacted a business through the platform reports a problem with the job. The row
--    lives in the business's tenant (organization_id) and is visible to the business (RLS by tenant) and, through
--    `customer_account_id`, to the customer who wrote it, as inquiries are. The business answers once; the operator
--    (platform role) closes it with an outcome and a short note the customer sees. Photos are the inquiry's photos
--    (media purpose `inquiry_photo`, already owned by the inquiry): `complaint_photos` only points at them.
--    Working response times are stored per complaint (`business_due_at`, `decision_due_at`) so a later change of the
--    working values never rewrites the promise the customer was shown.
-- 2. Licences. `marketplace.trades.licensed` (0001) is the per-trade "requires licence" switch; this adds the licence
--    wording and the operator's manual-check hint per trade, seeds the regulated trades, and adds
--    `business_licences`: one row per business and licensed trade with the type, the holder, the expiry, an optional
--    photo (media purpose `licence_photo`, owner and operator only) and the number, encrypted like the verification
--    numbers (AES-256-GCM, the same key and cipher, column `number_enc`).
-- 3. The directory row carries the public licence label for the card.

-- 1. Complaints.
CREATE TABLE marketplace.complaints (
    organization_id     uuid NOT NULL REFERENCES marketplace.businesses (organization_id),
    id                  uuid NOT NULL,
    inquiry_id          uuid NOT NULL,
    customer_account_id uuid REFERENCES identity.user_accounts (id) ON DELETE SET NULL,
    trade_id            uuid NOT NULL REFERENCES marketplace.trades (id),
    category            text NOT NULL CHECK (category IN ('no_show', 'price_changed', 'work_quality', 'behaviour', 'other')),
    description         text CHECK (length(description) BETWEEN 10 AND 1500),
    status              text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
    business_answer     text CHECK (length(business_answer) BETWEEN 2 AND 1500),
    business_answered_at timestamptz,
    business_due_at     timestamptz NOT NULL,
    decision_due_at     timestamptz NOT NULL,
    outcome             text CHECK (outcome IN ('resolved', 'unfounded', 'referred', 'warning', 'suspension')),
    outcome_note        text CHECK (length(outcome_note) BETWEEN 5 AND 500),
    closed_at           timestamptz,
    closed_by           uuid,
    erased_at           timestamptz,
    created_at          timestamptz NOT NULL,
    updated_at          timestamptz NOT NULL,
    PRIMARY KEY (organization_id, id),
    FOREIGN KEY (organization_id, inquiry_id) REFERENCES marketplace.inquiries (organization_id, id),
    CHECK ((business_answer IS NULL) = (business_answered_at IS NULL)),
    CHECK ((status = 'closed') = (closed_at IS NOT NULL AND outcome IS NOT NULL AND outcome_note IS NOT NULL)),
    CHECK (description IS NOT NULL OR erased_at IS NOT NULL)
);
-- One open complaint per inquiry, held by the database under concurrency.
CREATE UNIQUE INDEX ux_complaints_open_inquiry ON marketplace.complaints (organization_id, inquiry_id) WHERE status = 'open';
CREATE INDEX ix_complaints_customer ON marketplace.complaints (customer_account_id, created_at DESC) WHERE customer_account_id IS NOT NULL;
CREATE INDEX ix_complaints_business ON marketplace.complaints (organization_id, created_at DESC);
CREATE INDEX ix_complaints_queue ON marketplace.complaints (created_at) WHERE status = 'open';

CREATE TABLE marketplace.complaint_photos (
    organization_id uuid NOT NULL,
    complaint_id    uuid NOT NULL,
    media_id        uuid NOT NULL,
    position        smallint NOT NULL,
    PRIMARY KEY (organization_id, complaint_id, media_id),
    FOREIGN KEY (organization_id, complaint_id) REFERENCES marketplace.complaints (organization_id, id),
    FOREIGN KEY (organization_id, media_id) REFERENCES media.media_objects (organization_id, id)
);
CREATE UNIQUE INDEX ux_complaint_photos_media ON marketplace.complaint_photos (organization_id, media_id);

ALTER TABLE marketplace.complaints ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.complaint_photos ENABLE ROW LEVEL SECURITY;

CREATE POLICY complaints_app_select ON marketplace.complaints FOR SELECT TO $app_role$
USING (
    organization_id = nullif(current_setting('app.organization_id', true), '')::uuid
    OR customer_account_id = nullif(current_setting('app.user_account_id', true), '')::uuid
);
CREATE POLICY complaints_app_insert ON marketplace.complaints FOR INSERT TO $app_role$
WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);
CREATE POLICY complaints_app_update ON marketplace.complaints FOR UPDATE TO $app_role$
USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid)
WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);
CREATE POLICY complaint_photos_app_select ON marketplace.complaint_photos FOR SELECT TO $app_role$
USING (
    organization_id = nullif(current_setting('app.organization_id', true), '')::uuid
    OR EXISTS (
        SELECT 1 FROM marketplace.complaints c
        WHERE c.organization_id = complaint_photos.organization_id AND c.id = complaint_photos.complaint_id
          AND c.customer_account_id = nullif(current_setting('app.user_account_id', true), '')::uuid)
);
CREATE POLICY complaint_photos_app_insert ON marketplace.complaint_photos FOR INSERT TO $app_role$
WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);

CREATE POLICY complaints_platform ON marketplace.complaints TO $platform_role$ USING (true) WITH CHECK (true);
CREATE POLICY complaint_photos_platform ON marketplace.complaint_photos TO $platform_role$ USING (true) WITH CHECK (true);

-- The app role writes a complaint and the business's one answer; it never deletes. The erasure of a customer (app role,
-- in the business's tenant) clears the words (`erased_at`), as it does for an inquiry.
GRANT SELECT, INSERT ON marketplace.complaints, marketplace.complaint_photos TO $app_role$;
GRANT UPDATE (business_answer, business_answered_at, customer_account_id, description, erased_at, updated_at) ON marketplace.complaints TO $app_role$;
-- The operator's decision, and the daily retention clearing the words of old closed complaints.
GRANT SELECT ON marketplace.complaints, marketplace.complaint_photos TO $platform_role$;
GRANT UPDATE (status, outcome, outcome_note, closed_at, closed_by, description, business_answer, business_answered_at, erased_at, updated_at) ON marketplace.complaints TO $platform_role$;
GRANT UPDATE (status, updated_at) ON media.media_objects TO $platform_role$;
GRANT DELETE ON marketplace.complaint_photos TO $platform_role$;

-- 2. Licences.
ALTER TABLE marketplace.trades
    ADD COLUMN licence_label_he text CHECK (length(licence_label_he) BETWEEN 2 AND 60),
    ADD COLUMN licence_check_url text CHECK (licence_check_url ~ '^https://'),
    ADD COLUMN licence_check_hint_he text CHECK (length(licence_check_hint_he) BETWEEN 2 AND 400);

UPDATE marketplace.trades SET
    licence_label_he = 'רישיון חשמלאי',
    licence_check_url = 'https://dataquery.labor.gov.il/businessLicense/s/',
    licence_check_hint_he = 'בדיקה ידנית בשירות בדיקת הרישיונות של משרד העבודה (מינהל אסדרת עיסוקים), לפי מספר רישיון או שם. אם הרישיון לא מופיע, לבקש מהעסק צילום ברור של תעודת הרישיון.'
WHERE slug = 'chashmal';

-- Gas technicians (LPG, "גפ"מ") need a licence under the Gas (Safety and Licensing) law and the LPG law 2020. Added as a
-- launch-adjacent trade so the rule has something to apply to; whether it is offered at launch is an owner decision (docs/55).
INSERT INTO marketplace.trades (id, slug, name_he, licensed, position, licence_label_he, licence_check_url, licence_check_hint_he) VALUES
    ('00000000-0000-7000-8000-00000000c004', 'gaz', 'טכנאי גז (גפ"מ)', true, 4, 'רישיון גפ"מ',
     'https://www.gov.il/he/service/lpg_licensing_permits_and_inspection',
     'אין מרשם ציבורי פתוח של בעלי רישיון גפ"מ. לבקש תעודת רישיון בתוקף עם שם המחזיק ודרגה, ובספק לפנות למנהל הדלק והגז במשרד האנרגיה.')
ON CONFLICT (slug) DO NOTHING;

CREATE TABLE marketplace.business_licences (
    organization_id         uuid NOT NULL REFERENCES marketplace.businesses (organization_id),
    id                      uuid NOT NULL,
    trade_id                uuid NOT NULL REFERENCES marketplace.trades (id),
    licence_type            text NOT NULL CHECK (length(licence_type) BETWEEN 2 AND 60),
    number_enc              bytea NOT NULL,
    key_version             smallint NOT NULL,
    holder_name             text NOT NULL CHECK (length(holder_name) BETWEEN 2 AND 80),
    expires_on              date NOT NULL,
    photo_media_id          uuid,
    status                  text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'expired')),
    decision_note           text CHECK (length(decision_note) BETWEEN 5 AND 500),
    submitted_at            timestamptz NOT NULL,
    decided_at              timestamptz,
    decided_by              uuid,
    expiry_notice_sent_at   timestamptz,
    expired_at              timestamptz,
    created_at              timestamptz NOT NULL,
    updated_at              timestamptz NOT NULL,
    PRIMARY KEY (organization_id, id),
    UNIQUE (organization_id, trade_id),
    FOREIGN KEY (organization_id, photo_media_id) REFERENCES media.media_objects (organization_id, id)
);
CREATE INDEX ix_business_licences_queue ON marketplace.business_licences (submitted_at) WHERE status = 'pending';
CREATE INDEX ix_business_licences_expiry ON marketplace.business_licences (expires_on) WHERE status = 'approved';

ALTER TABLE marketplace.business_licences ENABLE ROW LEVEL SECURITY;
CREATE POLICY business_licences_app ON marketplace.business_licences TO $app_role$
USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid)
WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);
CREATE POLICY business_licences_platform ON marketplace.business_licences TO $platform_role$ USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE ON marketplace.business_licences TO $app_role$;
GRANT SELECT ON marketplace.business_licences TO $platform_role$;
GRANT UPDATE (status, decision_note, decided_at, decided_by, expiry_notice_sent_at, expired_at, updated_at) ON marketplace.business_licences TO $platform_role$;

-- The licence photo is a media object of the business's tenant; only the owner's and the operator's routes sign its URL.
ALTER TABLE media.media_objects DROP CONSTRAINT media_objects_purpose_check;
ALTER TABLE media.media_objects ADD CONSTRAINT media_objects_purpose_check
    CHECK (purpose = ANY (ARRAY['studio_cover'::text, 'avatar'::text, 'studio_logo'::text, 'studio_icon'::text,
                                'business_picture'::text, 'inquiry_photo'::text, 'licence_photo'::text]));

-- 3. The directory card's badge.
ALTER TABLE marketplace.directory_entries ADD COLUMN licence_label text CHECK (length(licence_label) BETWEEN 2 AND 120);
