-- Photos in inquiries and rule R-7 (task INQ-2; docs/56 sections 1.2 and 1.3, docs/51 rule R-7).
--
-- 1. Photos. A customer (no membership) or the business attaches photos to the chat. Each photo is a media object
--    with the new purpose `inquiry_photo`, owned by the inquiry (owner_id = the inquiry's id) inside the business's
--    tenant, so only that business's tenant and that customer (through the inquiry's row-level security) ever see a
--    message that points at it. A photo message carries one photo in `media_id` (0105's column); a photo is attached
--    to one message at most. For a customer's upload `created_by` is the customer's account (the customer has no
--    membership); for the business's it is the membership, as for every other upload.
-- 2. Rule R-7. A listed business whose last three inquiries, each past its 24 hours, all went unanswered within those
--    24 hours is paused in the directory by the Worker's daily run (`unanswered_paused_at`); answering an inquiry or
--    the owner's "resume" lifts the pause and restarts the count (`unanswered_counted_from`). The pause is part of
--    rule R-1's stored `listed`, so the directory, the public page and the search follow it.
-- 3. The notice to the owner about the pause is a notification whose subject is the business.

-- 1. Photos.
ALTER TABLE media.media_objects DROP CONSTRAINT media_objects_purpose_check;
ALTER TABLE media.media_objects ADD CONSTRAINT media_objects_purpose_check
    CHECK (purpose = ANY (ARRAY['studio_cover'::text, 'avatar'::text, 'studio_logo'::text, 'studio_icon'::text,
                                'business_picture'::text, 'inquiry_photo'::text]));

-- A photo goes to one message only; the service checks it first, this holds it under concurrency.
CREATE UNIQUE INDEX ux_inquiry_messages_media ON marketplace.inquiry_messages (organization_id, media_id)
    WHERE media_id IS NOT NULL;

-- The per-inquiry photo count and the uploads still waiting to be sent.
CREATE INDEX ix_media_objects_inquiry_photos ON media.media_objects (organization_id, owner_id, created_at)
    WHERE purpose = 'inquiry_photo';

-- 2. Rule R-7.
ALTER TABLE marketplace.businesses
    ADD COLUMN unanswered_paused_at timestamptz,
    ADD COLUMN unanswered_counted_from timestamptz;

-- The daily run (platform role) pauses; the app role (the owner, or a reply) lifts it (it already updates the row).
GRANT UPDATE (unanswered_paused_at, unanswered_counted_from) ON marketplace.businesses TO $platform_role$;
-- It reads when an inquiry was closed (an inquiry closed within its 24 hours without an answer does not count).
GRANT SELECT (closed_at) ON marketplace.inquiries TO $platform_role$;

CREATE INDEX ix_inquiries_r7 ON marketplace.inquiries (organization_id, created_at DESC);

-- 3. The owner's notice about the pause.
ALTER TABLE notifications.requests DROP CONSTRAINT IF EXISTS requests_subject_type_check;
ALTER TABLE notifications.requests ADD CONSTRAINT requests_subject_type_check
    CHECK (subject_type IN ('announcement', 'person', 'inquiry', 'business'));
