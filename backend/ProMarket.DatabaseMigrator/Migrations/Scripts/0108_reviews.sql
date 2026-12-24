-- Reviews and trust (docs/55, docs/58 task M-8): review requests, reviews by verified customers, reports and their
-- moderation, the rating per business, and the business verification numbers for the operator's queue.
--
-- - Tenant tables carry organization_id (the business), so platform_admin.delete_organization (0023) removes them with
--   the organization, and have RLS for the app role as in 0045. A customer writes a review inside the business's
--   tenant: the API sets app.organization_id to the business the review link belongs to, as joining by link does.
-- - The platform role reads what the public page, the review link and the operator queues need, and may change only
--   a review's status, a report's decision and a business's verification decision. It never reads a phone hash or
--   the business's private label for a past customer.
-- - A request's phone is kept only as HMAC-SHA256 keyed by the business, plus its last four digits for the business's
--   own list. A review shows its writer as a first name and an initial, copied when it is written; deleting the
--   account clears that name and the review stays as "former customer" (docs/56 section 4).

ALTER TABLE marketplace.businesses
    ADD COLUMN registration_number_enc   bytea,
    ADD COLUMN licence_number_enc        bytea,
    ADD COLUMN verification_key_version  smallint,
    ADD COLUMN verification_submitted_at timestamptz,
    ADD COLUMN verification_decided_at   timestamptz,
    ADD COLUMN verification_note         text CHECK (length(verification_note) BETWEEN 1 AND 500),
    ADD CHECK ((registration_number_enc IS NULL) = (verification_key_version IS NULL));

CREATE INDEX ix_businesses_verification_queue ON marketplace.businesses (verification_submitted_at)
    WHERE verification_status = 'pending' AND verification_submitted_at IS NOT NULL;

-- A link to write one review. Sent by the business to a past customer's phone (source review_request), or issued for
-- a customer who sent the business an inquiry (source inquiry, docs/55 section 3.1, wired by task M-5).
CREATE TABLE marketplace.review_requests (
    organization_id     uuid NOT NULL REFERENCES marketplace.businesses (organization_id),
    id                  uuid NOT NULL,
    source              text NOT NULL CHECK (source IN ('review_request', 'inquiry')),
    token_hash          bytea NOT NULL UNIQUE,
    phone_hash          bytea,
    phone_last4         text CHECK (phone_last4 ~ '^[0-9]{4}$'),
    customer_label      text CHECK (length(customer_label) BETWEEN 1 AND 40),
    customer_account_id uuid REFERENCES identity.user_accounts (id) ON DELETE SET NULL,
    inquiry_id          uuid,
    created_by          uuid,
    sent_at             timestamptz NOT NULL,
    expires_at          timestamptz NOT NULL,
    used_at             timestamptz,
    PRIMARY KEY (organization_id, id),
    CHECK (source <> 'review_request' OR (phone_hash IS NOT NULL AND phone_last4 IS NOT NULL)),
    CHECK (source <> 'inquiry' OR inquiry_id IS NOT NULL)
);
CREATE INDEX ix_review_requests_sent ON marketplace.review_requests (organization_id, sent_at DESC);
CREATE INDEX ix_review_requests_phone ON marketplace.review_requests (organization_id, phone_hash) WHERE phone_hash IS NOT NULL;

CREATE TABLE marketplace.reviews (
    organization_id     uuid NOT NULL REFERENCES marketplace.businesses (organization_id),
    id                  uuid NOT NULL,
    customer_account_id uuid REFERENCES identity.user_accounts (id) ON DELETE SET NULL,
    reviewer_name       text CHECK (length(reviewer_name) BETWEEN 1 AND 60),
    source              text NOT NULL CHECK (source IN ('review_request', 'inquiry')),
    request_id          uuid NOT NULL,
    inquiry_id          uuid,
    score_quality       smallint NOT NULL CHECK (score_quality BETWEEN 1 AND 5),
    score_price         smallint NOT NULL CHECK (score_price BETWEEN 1 AND 5),
    score_time          smallint NOT NULL CHECK (score_time BETWEEN 1 AND 5),
    score_attitude      smallint NOT NULL CHECK (score_attitude BETWEEN 1 AND 5),
    text                text CHECK (length(text) BETWEEN 1 AND 2000),
    status              text NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'held', 'hidden_by_operator')),
    business_reply      text CHECK (length(business_reply) BETWEEN 1 AND 1000),
    business_replied_at timestamptz,
    created_at          timestamptz NOT NULL,
    created_on          date NOT NULL,
    updated_at          timestamptz NOT NULL,
    PRIMARY KEY (organization_id, id),
    UNIQUE (organization_id, request_id),
    FOREIGN KEY (organization_id, request_id) REFERENCES marketplace.review_requests (organization_id, id),
    CHECK ((business_reply IS NULL) = (business_replied_at IS NULL))
);
-- Same-day duplicates are refused by the database; the 90-day rule R-4 is checked in the service under a lock.
CREATE UNIQUE INDEX ux_reviews_customer_day ON marketplace.reviews (organization_id, customer_account_id, created_on);
CREATE INDEX ix_reviews_public ON marketplace.reviews (organization_id, id DESC) WHERE status = 'published';

-- The writer's name goes with the account (docs/56 section 4).
CREATE FUNCTION marketplace.forget_reviewer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.customer_account_id IS NULL AND OLD.customer_account_id IS NOT NULL THEN
        NEW.reviewer_name := NULL;
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER reviews_forget_reviewer BEFORE UPDATE OF customer_account_id ON marketplace.reviews
    FOR EACH ROW EXECUTE FUNCTION marketplace.forget_reviewer();

CREATE TABLE marketplace.review_reports (
    organization_id     uuid NOT NULL,
    id                  uuid NOT NULL,
    review_id           uuid NOT NULL,
    reason              text NOT NULL CHECK (reason IN ('abuse', 'not_a_customer', 'personal_data', 'other')),
    note                text CHECK (length(note) BETWEEN 1 AND 500),
    reported_by         text NOT NULL CHECK (reported_by IN ('business', 'customer')),
    reporter_account_id uuid REFERENCES identity.user_accounts (id) ON DELETE SET NULL,
    created_at          timestamptz NOT NULL,
    decided_at          timestamptz,
    decision            text CHECK (decision IN ('published', 'hidden')),
    decided_by          uuid,
    PRIMARY KEY (organization_id, id),
    FOREIGN KEY (organization_id, review_id) REFERENCES marketplace.reviews (organization_id, id),
    CHECK ((decided_at IS NULL) = (decision IS NULL))
);
CREATE INDEX ix_review_reports_open ON marketplace.review_reports (created_at) WHERE decided_at IS NULL;
CREATE INDEX ix_review_reports_review ON marketplace.review_reports (organization_id, review_id);

-- The rating per business, from published reviews only (docs/55 section 4). security_invoker keeps the caller's RLS.
CREATE VIEW marketplace.business_ratings WITH (security_invoker = true) AS
SELECT organization_id,
       count(*)::int                                                                 AS review_count,
       round(avg((score_quality + score_price + score_time + score_attitude) / 4.0), 2) AS score_overall,
       round(avg(score_quality), 2)                                                  AS score_quality,
       round(avg(score_price), 2)                                                    AS score_price,
       round(avg(score_time), 2)                                                     AS score_time,
       round(avg(score_attitude), 2)                                                 AS score_attitude
FROM marketplace.reviews
WHERE status = 'published'
GROUP BY organization_id;

ALTER TABLE marketplace.review_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace.review_reports ENABLE ROW LEVEL SECURITY;

CREATE POLICY review_requests_app ON marketplace.review_requests TO $app_role$
USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid)
WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);
CREATE POLICY reviews_app ON marketplace.reviews TO $app_role$
USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid)
WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);
CREATE POLICY review_reports_app ON marketplace.review_reports TO $app_role$
USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid)
WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);

CREATE POLICY review_requests_platform ON marketplace.review_requests TO $platform_role$ USING (true);
CREATE POLICY reviews_platform ON marketplace.reviews TO $platform_role$ USING (true);
CREATE POLICY review_reports_platform ON marketplace.review_reports TO $platform_role$ USING (true);

-- Nothing of a review is ever deleted by the app (rule R-5); the organization's removal deletes it (0023).
GRANT SELECT, INSERT, UPDATE ON marketplace.review_requests, marketplace.reviews, marketplace.review_reports TO $app_role$;
GRANT SELECT ON marketplace.business_ratings TO $app_role$, $platform_role$;

-- The review link's lookup by token, without the phone hash or the business's label.
GRANT SELECT (organization_id, id, source, token_hash, customer_account_id, sent_at, expires_at, used_at)
    ON marketplace.review_requests TO $platform_role$;
GRANT SELECT ON marketplace.reviews, marketplace.review_reports TO $platform_role$;
GRANT UPDATE (status, updated_at) ON marketplace.reviews TO $platform_role$;
GRANT UPDATE (decided_at, decision, decided_by) ON marketplace.review_reports TO $platform_role$;
GRANT UPDATE (verification_status, verification_decided_at, verification_note, listed, updated_at, version)
    ON marketplace.businesses TO $platform_role$;

-- marketplace.reviews.reply (docs/52 section 4): read the business's reviews, reply, report, send review requests.
INSERT INTO authz.role_permissions (role_id, permission_key) VALUES
    ('00000000-0000-7000-8000-000000000001'::uuid, 'marketplace.reviews.reply');
