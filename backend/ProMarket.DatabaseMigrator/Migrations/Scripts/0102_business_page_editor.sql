-- The professional's business page editor (docs/58 task M-2, console half; docs/51 journey 2.2).
--
-- - Pictures of work go through the Media module like every other picture: a new purpose, `business_picture`, owned
--   by the business (the organization). Each finished upload adds a row to marketplace.business_pictures (up to 12,
--   checked by the service); it never replaces another picture.
-- - `published` is the owner's own switch to take a complete page out of the directory and back. Rule R-1 lists a
--   business only while it is published (it is listed last in the listing's missing list). Every page, existing or
--   new, starts published, so an approved and complete business is listed as soon as it is approved (journey 2.2
--   step 4) and nothing already listed changes.

ALTER TABLE media.media_objects DROP CONSTRAINT media_objects_purpose_check;
ALTER TABLE media.media_objects ADD CONSTRAINT media_objects_purpose_check
    CHECK (purpose = ANY (ARRAY['studio_cover'::text, 'avatar'::text, 'studio_logo'::text, 'studio_icon'::text, 'business_picture'::text]));

ALTER TABLE marketplace.businesses ADD COLUMN published boolean NOT NULL DEFAULT true;
