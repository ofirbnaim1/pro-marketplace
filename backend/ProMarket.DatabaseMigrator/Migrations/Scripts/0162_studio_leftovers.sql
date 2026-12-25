-- Studio leftovers (docs/57 SR-7b). The tables, columns and seed rows that only Tempo's studio app used. Safe because
-- no ProMarket environment holds real data yet (docs/58 E-1); local databases are migrated in place.
--
-- 1. The studio's public page, open join, share links with source codes and its app's brand (name, accent, logo,
--    icon) go: the business page `/p/<slug>` (docs/52) replaces them, and old `/s/<slug>` links redirect there.
--    Their permissions `marketing.publish` and `reports.view` (the source report) go too.
-- 2. The client role's Hebrew name is "לקוח" ("מתאמן" was the studio's word).
-- The notification reminders, groups and kinds are migration 0131 (docs/57 SR-7).

-- 1. Public studio page, open join, share links and brand.
ALTER TABLE organizations.memberships DROP CONSTRAINT memberships_source_link;
ALTER TABLE organizations.memberships DROP COLUMN source_link_id;
DROP TABLE marketing.links;
DROP SCHEMA marketing;
DROP TABLE organizations.public_pages;
DROP TABLE organizations.brands;
DELETE FROM authz.role_permissions WHERE permission_key IN ('marketing.publish', 'reports.view');

-- 2. Role names.
UPDATE authz.roles SET display_name = 'לקוח', updated_at = now() WHERE id = '00000000-0000-7000-8000-000000000004';
