-- Load-test data for a LOCAL perf database only (task PERF-1, docs/perf/load-test-2026-12.md). Fake data: no real
-- business, person, phone number or email (every email is @example.invalid, every phone in the +97250000xxxx test
-- range). It refuses to run unless the session sets promarket.allow_demo_seed to 'on' AND the database's name ends
-- in "_perf", so it can never land on the developer's own `promarket` database, let alone dev or production.
--
--   createdb promarket_perf; run the migrator with DATABASE_NAME=promarket_perf and the two demo seeds, then:
--   psql "postgresql://postgres:postgres@127.0.0.1:5432/promarket_perf" -v ON_ERROR_STOP=1 \
--        -c "SET promarket.allow_demo_seed = 'on'" -f tools/perf/seed-perf.sql
--
-- Size (psql variables, defaults below): :businesses businesses (2,000), :reviews published reviews (20,000),
-- :inquiries inquiries (50,000) with two messages each, 16 extra fake cities (20 in all). Reviews follow a long tail:
-- business 1 of the run (`perf-0001`, or `perf-00001` past 9,999) gets 10% of them, the worst case for the reviews list and the rating view.
-- Ids are fixed (…-7000-a…) so a second run is refused by the primary keys instead of doubling the data; drop the
-- database to start again.

\if :{?businesses} \else \set businesses 2000 \endif
\if :{?reviews} \else \set reviews 20000 \endif
\if :{?inquiries} \else \set inquiries 50000 \endif

DO $guard$
BEGIN
    IF coalesce(current_setting('promarket.allow_demo_seed', true), '') <> 'on' OR current_database() NOT LIKE '%\_perf' THEN
        RAISE EXCEPTION 'perf seed refused: only on a database named *_perf, after SET promarket.allow_demo_seed = ''on''';
    END IF;
END
$guard$;

-- Rows inserted in this transaction get ANALYZE before the next insert checks its foreign keys against them;
-- without it the checks plan for empty tables and the run takes many minutes instead of seconds.
BEGIN;
SELECT setseed(0.42);

-- 16 more cities, so counts and the sitemap see a national-size grid (3 trades x 20 cities).
INSERT INTO marketplace.cities (id, slug, name_he, area_slug, active, position)
SELECT ('00000000-0000-7000-a0d0-' || lpad(k::text, 12, '0'))::uuid, 'perf-city-' || lpad(k::text, 2, '0'),
       'עיר בדיקה ' || k, 'perf-area', true, 100 + k
FROM generate_series(1, 16) k;

CREATE TEMP TABLE perf_business ON COMMIT DROP AS
SELECT n,
       ('00000000-0000-7000-a000-' || lpad(n::text, 12, '0'))::uuid AS org,
       'perf-' || lpad(n::text, greatest(4, length((:businesses)::text)), '0') AS slug,
       'עסק בדיקה ' || n AS display_name,
       (SELECT array_agg(id) FROM (SELECT id FROM marketplace.trades ORDER BY random() + n * 0 LIMIT 1 + (n % 5 = 0)::int) t) AS trades,
       (SELECT array_agg(id) FROM (SELECT id FROM marketplace.cities ORDER BY random() + n * 0 LIMIT 1 + (n % 4)) c) AS cities,
       CASE WHEN n % 7 = 0 THEN NULL ELSE 'טקסט בדיקה על העסק מספר ' || n || '. שירות מהיר, אחריות, הצעת מחיר לפני העבודה.' END AS about,
       1 + n % 25 AS years,
       n % 7 AS pictures,
       (n * 37) % 700 AS days_listed,
       -- About 5% are not public (unlisted, suspended or a lapsed subscription): the live test must drop them.
       CASE n % 20 WHEN 3 THEN 'unlisted' WHEN 9 THEN 'suspended' WHEN 15 THEN 'lapsed' ELSE 'live' END AS state
FROM generate_series(1, :businesses) n;

INSERT INTO organizations.organizations (id, slug, display_name, status, created_at, updated_at)
SELECT org, slug, display_name, CASE WHEN state = 'suspended' THEN 'suspended' ELSE 'active' END,
       now() - make_interval(days => days_listed + 3), now()
FROM perf_business;

INSERT INTO billing.billing_accounts (organization_id, created_at, updated_at)
SELECT org, now(), now() FROM perf_business;

INSERT INTO billing.subscriptions (organization_id, id, plan_version_id, state, trial_ends_at, created_at, updated_at)
SELECT org, ('00000000-0000-7000-a100-' || lpad(n::text, 12, '0'))::uuid,
       (SELECT id FROM billing.plan_versions ORDER BY id LIMIT 1),
       CASE WHEN state = 'lapsed' THEN 'canceled' WHEN n % 3 = 0 THEN 'trialing' ELSE 'active' END,
       now() + interval '30 days', now(), now()
FROM perf_business;

INSERT INTO marketplace.businesses (organization_id, about, years_in_business, verification_status, listed, created_at, updated_at)
SELECT org, about, years, 'approved', state <> 'unlisted', now() - make_interval(days => days_listed + 3), now()
FROM perf_business;
ANALYZE organizations.organizations, billing.subscriptions, marketplace.businesses;

INSERT INTO marketplace.business_trades (organization_id, trade_id) SELECT org, unnest(trades) FROM perf_business;
INSERT INTO marketplace.business_cities (organization_id, city_id) SELECT org, unnest(cities) FROM perf_business;

INSERT INTO marketplace.price_lines (organization_id, id, label, price_from_ils, price_to_ils, position)
SELECT org, ('00000000-0000-7000-a200-' || lpad((n * 10 + k)::text, 12, '0'))::uuid, 'שירות בדיקה ' || k,
       150 + (n * 13 + k * 50) % 900, NULL, k
FROM perf_business, generate_series(0, n % 4 - 1) k;

INSERT INTO media.media_objects (organization_id, id, purpose, owner_id, status, content_type, declared_bytes, created_by, created_at, updated_at)
SELECT org, ('00000000-0000-7000-a300-' || lpad((n * 10 + k)::text, 12, '0'))::uuid, 'studio_cover', org, 'ready', 'image/webp', 1000,
       org, now(), now()
FROM perf_business, generate_series(1, pictures) k;

INSERT INTO marketplace.business_pictures (organization_id, media_id, position)
SELECT org, ('00000000-0000-7000-a300-' || lpad((n * 10 + k)::text, 12, '0'))::uuid, k - 1
FROM perf_business, generate_series(1, pictures) k;

-- Customers: fake accounts, one per 10 inquiries.
INSERT INTO identity.user_accounts (id, status, email, email_verified, display_name, identity_synced_at, created_at, updated_at)
SELECT ('00000000-0000-7000-a400-' || lpad(k::text, 12, '0'))::uuid, 'active', 'perf-customer-' || k || '@example.invalid', true,
       'לקוח בדיקה ' || k, now(), now(), now()
FROM generate_series(1, greatest(:inquiries / 10, :reviews / 4)) k;
ANALYZE identity.user_accounts;

-- Inquiries: each to a random business, from a random customer, with its own person row in that business.
CREATE TEMP TABLE perf_inquiry ON COMMIT DROP AS
SELECT k,
       b.org, b.trades[1] AS trade_id, b.cities[1] AS city_id,
       ('00000000-0000-7000-a500-' || lpad(k::text, 12, '0'))::uuid AS id,
       ('00000000-0000-7000-a400-' || lpad((1 + (k * 7919) % (:inquiries / 10))::text, 12, '0'))::uuid AS account_id,
       now() - make_interval(mins => (k * 7) % 200000) AS created_at,
       (k * 31) % 600 AS reply_minutes
FROM (SELECT k, 1 + floor(random() * :businesses)::int AS n FROM generate_series(1, :inquiries) k) g
JOIN perf_business b ON b.n = g.n;
-- One person per customer in each business (people.ux_people_login), as the inquiry flow makes it.
ALTER TABLE perf_inquiry ADD COLUMN person_id uuid;
UPDATE perf_inquiry SET person_id = md5(org::text || account_id::text)::uuid;

INSERT INTO people.people (organization_id, id, display_name, status, user_account_id, source, created_at, updated_at)
SELECT DISTINCT ON (org, account_id) org, person_id, 'לקוח בדיקה', 'active', account_id, 'inquiry', created_at, created_at
FROM perf_inquiry ORDER BY org, account_id, created_at;
ANALYZE people.people;

INSERT INTO marketplace.inquiries (organization_id, id, customer_account_id, customer_person_id, trade_id, city_id, description,
    urgency, status, first_reply_at, last_message_at, customer_read_at, done_at, created_at, updated_at)
SELECT org, id, account_id, person_id, trade_id, city_id, 'תיאור עבודה לבדיקת עומס מספר ' || k,
       (ARRAY['today', 'this_week', 'flexible'])[1 + k % 3],
       (ARRAY['new', 'contacted', 'quoted', 'won', 'lost', 'closed'])[1 + k % 6],
       CASE WHEN k % 6 = 0 THEN NULL ELSE created_at + make_interval(mins => reply_minutes) END,
       created_at + make_interval(mins => reply_minutes), created_at,
       CASE WHEN k % 6 = 3 THEN created_at + interval '2 days' END,
       created_at, created_at
FROM perf_inquiry;
ANALYZE marketplace.inquiries;

INSERT INTO marketplace.inquiry_messages (organization_id, inquiry_id, id, author, author_account_id, body, created_at)
SELECT org, id, ('00000000-0000-7000-a700-' || lpad((k * 2)::text, 12, '0'))::uuid, 'customer', account_id,
       'הודעת בדיקה מהלקוח', created_at
FROM perf_inquiry
UNION ALL
SELECT org, id, ('00000000-0000-7000-a700-' || lpad((k * 2 + 1)::text, 12, '0'))::uuid, 'business', NULL,
       'תשובת בדיקה מהעסק', created_at + make_interval(mins => reply_minutes)
FROM perf_inquiry WHERE k % 6 <> 0;

-- Reviews: 10% on business 1, the rest spread; each through its own (used) review request.
CREATE TEMP TABLE perf_review ON COMMIT DROP AS
SELECT k,
       CASE WHEN k <= :reviews / 10 THEN 1 ELSE 1 + floor(random() * :businesses)::int END AS n,
       ('00000000-0000-7000-a800-' || lpad(k::text, 12, '0'))::uuid AS id,
       ('00000000-0000-7000-a900-' || lpad(k::text, 12, '0'))::uuid AS request_id,
       ('00000000-0000-7000-a400-' || lpad((1 + k % greatest(:inquiries / 10, :reviews / 4))::text, 12, '0'))::uuid AS account_id,
       now() - make_interval(hours => k * 3 % 20000, mins => k % 60) AS created_at
FROM generate_series(1, :reviews) k;

INSERT INTO marketplace.review_requests (organization_id, id, source, token_hash, phone_hash, phone_last4, customer_account_id, sent_at, expires_at, used_at)
SELECT b.org, r.request_id, 'review_request', sha256(convert_to('perf-' || r.k, 'UTF8')),
       sha256(convert_to('perf-phone-' || r.k, 'UTF8')), lpad((r.k % 10000)::text, 4, '0'), r.account_id,
       r.created_at - interval '1 day', r.created_at + interval '13 days', r.created_at
FROM perf_review r JOIN perf_business b ON b.n = r.n;
ANALYZE marketplace.review_requests;

INSERT INTO marketplace.reviews (organization_id, id, customer_account_id, reviewer_name, source, request_id, score_quality,
    score_price, score_time, score_attitude, text, status, business_reply, business_replied_at, created_at, created_on, updated_at)
SELECT b.org, r.id, r.account_id, 'לקוח ' || r.k, 'review_request', r.request_id,
       3 + r.k % 3, 2 + r.k % 4, 3 + (r.k / 3) % 3, 4 + r.k % 2,
       CASE WHEN r.k % 3 = 0 THEN NULL ELSE 'חוות דעת לבדיקת עומס מספר ' || r.k || '. עבודה טובה ומקצועית.' END,
       CASE WHEN r.k % 50 = 0 THEN 'held' ELSE 'published' END,
       CASE WHEN r.k % 5 = 0 THEN 'תודה רבה!' END, CASE WHEN r.k % 5 = 0 THEN r.created_at + interval '1 day' END,
       r.created_at, (r.created_at AT TIME ZONE 'Asia/Jerusalem')::date, r.created_at
FROM perf_review r JOIN perf_business b ON b.n = r.n;
ANALYZE marketplace.reviews;

-- The directory rows for the public businesses, ranking v1 in the shape DirectoryIndex writes it (docs/54 section 4).
-- A few rows of non-public businesses stay too, as a stale row would between a change and the daily rebuild.
INSERT INTO marketplace.directory_entries (
    organization_id, slug, display_name, summary, cover_media_id, rating_avg, rating_count, years_in_business, verified,
    price_from_ils, response_minutes_p50, rank_score, listed_since, updated_at)
SELECT b.org, b.slug, b.display_name, b.about,
       CASE WHEN b.pictures > 0 THEN ('00000000-0000-7000-a300-' || lpad((b.n * 10 + 1)::text, 12, '0'))::uuid END,
       r.score_overall, coalesce(r.review_count, 0), b.years, true,
       (SELECT min(price_from_ils) FROM marketplace.price_lines p WHERE p.organization_id = b.org),
       resp.p50,
       round(least(1, ((4.2 * 5 + coalesce(r.score_overall * r.review_count, 0)) / (5 + coalesce(r.review_count, 0))) / 5) * 0.6
             + (CASE WHEN resp.p50 IS NULL THEN 0.5 ELSE 60.0 / (60 + resp.p50) END) * 0.25
             + ((b.about IS NOT NULL)::int + (b.n % 4 > 0)::int + least(b.pictures, 6) / 6.0) / 3.0 * 0.15
             + (CASE WHEN b.days_listed < 30 THEN 0.05 ELSE 0 END), 6),
       now() - make_interval(days => b.days_listed), now()
FROM perf_business b
LEFT JOIN marketplace.business_ratings r ON r.organization_id = b.org
LEFT JOIN LATERAL (
    SELECT percentile_disc(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM i.first_reply_at - i.created_at) / 60)::int AS p50
    FROM marketplace.inquiries i WHERE i.organization_id = b.org AND i.first_reply_at IS NOT NULL) resp ON true
WHERE b.pictures > 0 AND (b.state = 'live' OR b.n % 3 = 0);

INSERT INTO marketplace.directory_trade_city (organization_id, trade_id, city_id)
SELECT b.org, t, c FROM perf_business b JOIN marketplace.directory_entries e ON e.organization_id = b.org,
     unnest(b.trades) t, unnest(b.cities) c
ON CONFLICT DO NOTHING;

COMMIT;

ANALYZE;
