-- Privacy for the marketplace data (task PRIV-1, Privacy Protection Law amendment 13; docs/legal/data-inventory.md,
-- docs/56 section 4).
--
-- 1. Erasure of a customer (DELETE /api/v1/me). The account's own messages lose their words and pictures but keep
--    their place in the business's thread (`erased_at`); a message can be erased, never edited, and a trigger holds
--    the app to that. The inquiry keeps its trade, city, status and dates, and its free text is replaced (`erased_at`).
-- 2. Retention (the Worker's daily `retention.daily` run, platform role). 24 months after an inquiry's last activity
--    its messages are deleted and its free text replaced (`purged_at`); unused review links go 30 days after they
--    expire; a used link keeps no phone hash, last digits or label after 180 days (`redacted_at`); phone sign-in
--    challenges go after a day.
-- 3. Business data export for the owner: the `business.export` permission, owner role only.

-- 1. Messages: erased, never edited.
ALTER TABLE marketplace.inquiry_messages ADD COLUMN erased_at timestamptz;

DO $$
DECLARE
    name text;
BEGIN
    -- 0105's unnamed CHECK (body IS NOT NULL OR media_id IS NOT NULL).
    FOR name IN
        SELECT conname FROM pg_constraint
        WHERE conrelid = 'marketplace.inquiry_messages'::regclass AND contype = 'c'
          AND pg_get_constraintdef(oid) LIKE '%media_id IS NOT NULL%'
    LOOP
        EXECUTE format('ALTER TABLE marketplace.inquiry_messages DROP CONSTRAINT %I', name);
    END LOOP;
END
$$;

ALTER TABLE marketplace.inquiry_messages ADD CONSTRAINT inquiry_messages_content_check
    CHECK (body IS NOT NULL OR media_id IS NOT NULL OR erased_at IS NOT NULL);
ALTER TABLE marketplace.inquiry_messages ADD CONSTRAINT inquiry_messages_erased_check
    CHECK (erased_at IS NULL OR (body IS NULL AND media_id IS NULL));

CREATE FUNCTION marketplace.inquiry_messages_erase_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.erased_at IS NULL
       OR NEW.organization_id <> OLD.organization_id OR NEW.inquiry_id <> OLD.inquiry_id OR NEW.id <> OLD.id
       OR NEW.author <> OLD.author OR NEW.created_at <> OLD.created_at
       OR NEW.author_account_id IS DISTINCT FROM OLD.author_account_id AND NEW.author_account_id IS NOT NULL THEN
        RAISE EXCEPTION 'An inquiry message can be erased, never edited.' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END
$$;

-- The FK's own SET NULL on author_account_id (account deletion) changes only that column, so it may pass.
CREATE TRIGGER inquiry_messages_erase_only BEFORE UPDATE OF organization_id, inquiry_id, id, author, body, media_id, erased_at, created_at
    ON marketplace.inquiry_messages FOR EACH ROW EXECUTE FUNCTION marketplace.inquiry_messages_erase_only();

GRANT UPDATE (body, media_id, erased_at) ON marketplace.inquiry_messages TO $app_role$;
CREATE POLICY inquiry_messages_app_erase ON marketplace.inquiry_messages FOR UPDATE TO $app_role$
USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid)
WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);

-- The inquiry: when the customer erased it, and when retention removed its chat.
ALTER TABLE marketplace.inquiries
    ADD COLUMN erased_at timestamptz,
    ADD COLUMN purged_at timestamptz;

-- 2. Retention as the platform role.
CREATE INDEX ix_inquiries_retention ON marketplace.inquiries (last_message_at) WHERE purged_at IS NULL;

GRANT SELECT (last_message_at, updated_at, purged_at, erased_at) ON marketplace.inquiries TO $platform_role$;
GRANT UPDATE (description, neighbourhood, preferred_time, purged_at) ON marketplace.inquiries TO $platform_role$;
CREATE POLICY inquiries_platform_purge ON marketplace.inquiries FOR UPDATE TO $platform_role$ USING (true) WITH CHECK (true);

GRANT SELECT (organization_id, inquiry_id, id, media_id), DELETE ON marketplace.inquiry_messages TO $platform_role$;
CREATE POLICY inquiry_messages_platform_select ON marketplace.inquiry_messages FOR SELECT TO $platform_role$ USING (true);
CREATE POLICY inquiry_messages_platform_delete ON marketplace.inquiry_messages FOR DELETE TO $platform_role$ USING (true);

-- Pictures of purged messages are marked deleted; their objects follow (local sweep, docs/legal/data-inventory.md).
GRANT UPDATE (status, updated_at) ON media.media_objects TO $platform_role$;

-- Review links: redacted after use, deleted when never used.
ALTER TABLE marketplace.review_requests ADD COLUMN redacted_at timestamptz;

DO $$
DECLARE
    name text;
BEGIN
    -- 0108's unnamed CHECK (source <> 'review_request' OR (phone_hash IS NOT NULL AND phone_last4 IS NOT NULL)).
    FOR name IN
        SELECT conname FROM pg_constraint
        WHERE conrelid = 'marketplace.review_requests'::regclass AND contype = 'c'
          AND pg_get_constraintdef(oid) LIKE '%phone_hash IS NOT NULL%'
    LOOP
        EXECUTE format('ALTER TABLE marketplace.review_requests DROP CONSTRAINT %I', name);
    END LOOP;
END
$$;

ALTER TABLE marketplace.review_requests ADD CONSTRAINT review_requests_phone_check
    CHECK (source <> 'review_request' OR redacted_at IS NOT NULL OR (phone_hash IS NOT NULL AND phone_last4 IS NOT NULL));
ALTER TABLE marketplace.review_requests ADD CONSTRAINT review_requests_redacted_check
    CHECK (redacted_at IS NULL OR (phone_hash IS NULL AND phone_last4 IS NULL AND customer_label IS NULL));

GRANT SELECT (redacted_at) ON marketplace.review_requests TO $platform_role$;
GRANT UPDATE (phone_hash, phone_last4, customer_label, redacted_at), DELETE ON marketplace.review_requests TO $platform_role$;

-- Phone sign-in challenges: not tenant data, no row-level security (0106).
GRANT SELECT (created_at), DELETE ON identity.phone_sign_in_challenges TO $platform_role$;

-- 3. business.export: the owner's copy of the business's data (docs/legal/data-inventory.md section 4).
INSERT INTO authz.role_permissions (role_id, permission_key) VALUES
    ('00000000-0000-7000-8000-000000000001'::uuid, 'business.export');
