-- Demo people for a LOCAL database only (docs/local-run/README.md): the accounts the local sign-in page offers
-- (backend/ProMarket.Api/LocalDevelopment/LocalSignIn.cs, issuer urn:promarket:local-sign-in), their ownership of two
-- demo businesses from seed-local-directory.sql, and the demo operator. Fictional people, example.com emails; the two
-- demo customers have a verified phone in an unassigned range (050-000-01xx), because review links sent to a phone open
-- only for the account that verified it (rule R-4, docs/55 section 8). Run after seed-local-directory.sql, as the master user, with promarket.allow_demo_seed on; idempotent.
-- tools/local/seed-demo-activity.mjs then adds reviews, a review link, a verification request and inquiries through
-- the API, so those rows go through the real code (hashes, encryption, audit).

DO $guard$
BEGIN
    IF coalesce(current_setting('promarket.allow_demo_seed', true), '') <> 'on' THEN
        RAISE EXCEPTION 'demo seed refused: SET promarket.allow_demo_seed = ''on'' first, on a local database only';
    END IF;
END
$guard$;

BEGIN;

CREATE TEMP TABLE demo_account (n int PRIMARY KEY, subject text, email text, display_name text) ON COMMIT DROP;
INSERT INTO demo_account VALUES
    (1, 'local-demo-customer', 'dana.demo@example.com', 'דנה לוי'),
    (2, 'local-demo-pro', 'avi.demo@example.com', 'אבי כהן'),
    (3, 'local-demo-operator', 'operator.demo@example.com', 'צוות ProMarket'),
    (4, 'local-demo-customer-2', 'yossi.demo@example.com', 'יוסי מזרחי'),
    (5, 'local-demo-pro-2', 'ronit.demo@example.com', 'רונית שחר');

INSERT INTO identity.user_accounts (id, status, email, email_verified, display_name, locale, identity_synced_at, created_at, updated_at)
SELECT ('00000000-0000-7000-9400-' || lpad(n::text, 12, '0'))::uuid, 'active', email, true, display_name, 'he-IL', now(), now(), now()
FROM demo_account
ON CONFLICT (id) DO NOTHING;

-- Rule R-4: the demo reviews of seed-demo-activity.mjs come from these verified phones.
UPDATE identity.user_accounts SET phone_e164 = p.e164, phone_verified_at = coalesce(phone_verified_at, now())
FROM (VALUES (1, '+972500000101'), (4, '+972500000102')) AS p (n, e164)
WHERE id = ('00000000-0000-7000-9400-' || lpad(p.n::text, 12, '0'))::uuid AND phone_e164 IS NULL;

INSERT INTO identity.external_identities (id, user_account_id, issuer, subject, created_at)
SELECT ('00000000-0000-7000-9410-' || lpad(n::text, 12, '0'))::uuid, ('00000000-0000-7000-9400-' || lpad(n::text, 12, '0'))::uuid,
       'urn:promarket:local-sign-in', subject, now()
FROM demo_account a
WHERE NOT EXISTS (SELECT 1 FROM identity.external_identities e WHERE e.issuer = 'urn:promarket:local-sign-in' AND e.subject = a.subject);

-- Owners: Avi owns business 1 (קור השרון מיזוג אוויר, listed); Ronit owns business 20 (קשר חשמל), which waits for
-- verification, so the operator's queue has an item.
CREATE TEMP TABLE demo_owner (account int, business int) ON COMMIT DROP;
INSERT INTO demo_owner VALUES (2, 1), (5, 20);

INSERT INTO organizations.memberships (organization_id, id, user_account_id, role, status, created_at, updated_at)
SELECT ('00000000-0000-7000-9000-' || lpad(business::text, 12, '0'))::uuid, ('00000000-0000-7000-9500-' || lpad(business::text, 12, '0'))::uuid,
       ('00000000-0000-7000-9400-' || lpad(account::text, 12, '0'))::uuid, 'owner', 'active', now(), now()
FROM demo_owner
ON CONFLICT DO NOTHING;

INSERT INTO authz.role_assignments (organization_id, id, membership_id, role_id, status, created_at, updated_at)
SELECT ('00000000-0000-7000-9000-' || lpad(business::text, 12, '0'))::uuid, ('00000000-0000-7000-9510-' || lpad(business::text, 12, '0'))::uuid,
       ('00000000-0000-7000-9500-' || lpad(business::text, 12, '0'))::uuid, '00000000-0000-7000-8000-000000000001', 'active', now(), now()
FROM demo_owner
ON CONFLICT DO NOTHING;

INSERT INTO people.people (organization_id, id, display_name, status, user_account_id, membership_id, source, created_at, updated_at)
SELECT ('00000000-0000-7000-9000-' || lpad(o.business::text, 12, '0'))::uuid, ('00000000-0000-7000-9520-' || lpad(o.business::text, 12, '0'))::uuid,
       a.display_name, 'active', ('00000000-0000-7000-9400-' || lpad(o.account::text, 12, '0'))::uuid,
       ('00000000-0000-7000-9500-' || lpad(o.business::text, 12, '0'))::uuid, 'organization_created', now(), now()
FROM demo_owner o JOIN demo_account a ON a.n = o.account
ON CONFLICT DO NOTHING;

UPDATE organizations.organizations SET created_by_user_id = ('00000000-0000-7000-9400-' || lpad(o.account::text, 12, '0'))::uuid
FROM demo_owner o
WHERE id = ('00000000-0000-7000-9000-' || lpad(o.business::text, 12, '0'))::uuid AND created_by_user_id IS NULL;

-- Business 20 goes back to "not verified yet" until seed-demo-activity.mjs submits its numbers; not listed meanwhile.
UPDATE marketplace.businesses SET verification_status = 'pending', listed = false, updated_at = now()
WHERE organization_id = '00000000-0000-7000-9000-000000000020' AND verification_submitted_at IS NULL;
DELETE FROM marketplace.directory_trade_city WHERE organization_id = '00000000-0000-7000-9000-000000000020';
DELETE FROM marketplace.directory_entries WHERE organization_id = '00000000-0000-7000-9000-000000000020';

INSERT INTO platform_admin.operators (id, email, issuer, subject, status, created_at, updated_at)
SELECT '00000000-0000-7000-9600-000000000001', 'operator.demo@example.com', 'urn:promarket:local-sign-in', 'local-demo-operator', 'active', now(), now()
WHERE NOT EXISTS (SELECT 1 FROM platform_admin.operators WHERE issuer = 'urn:promarket:local-sign-in' AND subject = 'local-demo-operator');

COMMIT;
