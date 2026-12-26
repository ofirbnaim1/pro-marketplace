-- Demo data for a LOCAL or DEV database only: twenty fictional businesses across the launch trades and the Sharon
-- cities (docs/51 section 1), listed in the directory (docs/54, task M-3). Fake names, no real people, no phone numbers
-- or emails. Never run it on production: it refuses unless the session sets promarket.allow_demo_seed to 'on' first.
--
--   psql "<local connection>" -v ON_ERROR_STOP=1 -c "SET promarket.allow_demo_seed = 'on'" -f tools/database/seed-local-directory.sql
--
-- Run it as the database owner (master), after the migrations. It is idempotent: fixed ids, ON CONFLICT DO NOTHING
-- for the businesses and a recomputed directory. Pictures are media rows without bytes (rule R-1 needs a picture to
-- list a business); tools/local/demo-photos.mjs writes their files into the local picture store. The directory rows use ranking v1
-- (docs/54 section 4) as DirectoryRanking computes it; the next page change or the daily rebuild rewrites them
-- (DirectoryFlowTests.TheLocalDemoSeed_ListsTwentyBusinesses_AsTheRebuildWould checks that they agree).

DO $guard$
BEGIN
    IF coalesce(current_setting('promarket.allow_demo_seed', true), '') <> 'on' THEN
        RAISE EXCEPTION 'demo seed refused: SET promarket.allow_demo_seed = ''on'' first, on a local or dev database only';
    END IF;
END
$guard$;

BEGIN;

CREATE TEMP TABLE demo_business (
    n int PRIMARY KEY, slug text, display_name text, trades uuid[], cities uuid[], about text, years int,
    pictures int, days_listed int) ON COMMIT DROP;
CREATE TEMP TABLE demo_price (n int, position int, label text, price_from int, price_to int) ON COMMIT DROP;

INSERT INTO demo_business VALUES
    (1, 'demo-kor-hasharon', 'קור השרון מיזוג אוויר', ARRAY['00000000-0000-7000-8000-00000000c001']::uuid[], ARRAY['00000000-0000-7000-8000-00000000d001', '00000000-0000-7000-8000-00000000d002', '00000000-0000-7000-8000-00000000d003']::uuid[],
     'התקנה, תיקון ותחזוקה של מזגנים עיליים ומיני מרכזיים. טכנאי מוסמך, אחריות לשנה על כל עבודה, הגעה באותו יום ברוב המקרים.', 14, 5, 200),
    (2, 'demo-avir-tov', 'אוויר טוב', ARRAY['00000000-0000-7000-8000-00000000c001']::uuid[], ARRAY['00000000-0000-7000-8000-00000000d001', '00000000-0000-7000-8000-00000000d004']::uuid[],
     'מתמחים במזגנים מיני מרכזיים לבתים פרטיים ודירות. תכנון, התקנה ושירות.', 9, 3, 120),
    (3, 'demo-mizug-plus', 'מיזוג פלוס', ARRAY['00000000-0000-7000-8000-00000000c001']::uuid[], ARRAY['00000000-0000-7000-8000-00000000d002', '00000000-0000-7000-8000-00000000d003']::uuid[],
     'שירות מהיר לתקלות מזגנים, כולל סופי שבוע. עובדים עם כל היצרנים.', 6, 2, 15),
    (4, 'demo-breeze', 'בריז מערכות מיזוג', ARRAY['00000000-0000-7000-8000-00000000c001']::uuid[], ARRAY['00000000-0000-7000-8000-00000000d004', '00000000-0000-7000-8000-00000000d001']::uuid[],
     'פירוק והרכבה במעבר דירה, התקנות חדשות וניקוי יסודי.', 11, 4, 300),
    (5, 'demo-north-cool', 'צפון קול', ARRAY['00000000-0000-7000-8000-00000000c001']::uuid[], ARRAY['00000000-0000-7000-8000-00000000d003']::uuid[],
     NULL, 3, 1, 10),
    (6, 'demo-kfar-cool', 'קרירות כפר סבא', ARRAY['00000000-0000-7000-8000-00000000c001']::uuid[], ARRAY['00000000-0000-7000-8000-00000000d002']::uuid[],
     'עסק משפחתי בכפר סבא מאז 2008. מזגנים, מאווררי תקרה ומטהרי אוויר.', 17, 6, 400),
    (7, 'demo-tal-pipes', 'טל צנרת ואינסטלציה', ARRAY['00000000-0000-7000-8000-00000000c002']::uuid[], ARRAY['00000000-0000-7000-8000-00000000d001', '00000000-0000-7000-8000-00000000d002']::uuid[],
     'פתיחת סתימות, איתור נזילות במצלמה תרמית והחלפת צנרת. זמינות 24/7.', 12, 4, 250),
    (8, 'demo-mayim-zorem', 'מים זורמים', ARRAY['00000000-0000-7000-8000-00000000c002']::uuid[], ARRAY['00000000-0000-7000-8000-00000000d004', '00000000-0000-7000-8000-00000000d001']::uuid[],
     'אינסטלטור מוסמך לבתים ולמשרדים: ברזים, אסלות, דודי שמש וחיבורי מכונות כביסה.', 8, 2, 90),
    (9, 'demo-instal-hod', 'אינסטלציה הוד', ARRAY['00000000-0000-7000-8000-00000000c002']::uuid[], ARRAY['00000000-0000-7000-8000-00000000d003', '00000000-0000-7000-8000-00000000d002']::uuid[],
     'שירות אינסטלציה בהוד השרון והסביבה, הצעת מחיר מסודרת לפני כל עבודה.', 5, 3, 20),
    (10, 'demo-dud-shemesh', 'דוד ושמש', ARRAY['00000000-0000-7000-8000-00000000c002']::uuid[], ARRAY['00000000-0000-7000-8000-00000000d001', '00000000-0000-7000-8000-00000000d003', '00000000-0000-7000-8000-00000000d004']::uuid[],
     'התקנה ותיקון של דודי שמש וחשמל, החלפת גופי חימום ותרמוסטטים.', 20, 5, 500),
    (11, 'demo-sababa-plumb', 'צנרת סבבה', ARRAY['00000000-0000-7000-8000-00000000c002']::uuid[], ARRAY['00000000-0000-7000-8000-00000000d004']::uuid[],
     NULL, 2, 1, 5),
    (12, 'demo-hamekor', 'המקור שירותי אינסטלציה', ARRAY['00000000-0000-7000-8000-00000000c002']::uuid[], ARRAY['00000000-0000-7000-8000-00000000d002']::uuid[],
     'שיפוץ חדרי רחצה, החלפת צנרת ישנה ותיקון נזקי מים מול חברות ביטוח.', 15, 6, 350),
    (13, 'demo-hashmal-or', 'אור חשמל', ARRAY['00000000-0000-7000-8000-00000000c003']::uuid[], ARRAY['00000000-0000-7000-8000-00000000d001', '00000000-0000-7000-8000-00000000d002']::uuid[],
     'חשמלאי מוסמך: לוחות חשמל, הארקות, תאורה ובדיקות תקינות לדירה.', 10, 4, 180),
    (14, 'demo-volt', 'וולט חשמל ותאורה', ARRAY['00000000-0000-7000-8000-00000000c003']::uuid[], ARRAY['00000000-0000-7000-8000-00000000d004', '00000000-0000-7000-8000-00000000d003']::uuid[],
     'תכנון ותאורה לבית, התקנת גופי תאורה ושקעים, עבודות חשמל לשיפוצים.', 7, 3, 60),
    (15, 'demo-hashmal-mahir', 'חשמל מהיר', ARRAY['00000000-0000-7000-8000-00000000c003']::uuid[], ARRAY['00000000-0000-7000-8000-00000000d002', '00000000-0000-7000-8000-00000000d003', '00000000-0000-7000-8000-00000000d001']::uuid[],
     'קריאות שירות לתקלות חשמל, הפסקות חשמל וקצרים. מגיעים מהר.', 4, 2, 12),
    (16, 'demo-netz', 'ניצוץ עבודות חשמל', ARRAY['00000000-0000-7000-8000-00000000c003']::uuid[], ARRAY['00000000-0000-7000-8000-00000000d004']::uuid[],
     'עמדות טעינה לרכב חשמלי, הגדלת חיבור ובדיקות בטיחות.', 13, 5, 280),
    (17, 'demo-binyan-plus', 'בניין פלוס שירותים', ARRAY['00000000-0000-7000-8000-00000000c002', '00000000-0000-7000-8000-00000000c003']::uuid[], ARRAY['00000000-0000-7000-8000-00000000d001', '00000000-0000-7000-8000-00000000d004']::uuid[],
     'אינסטלציה וחשמל במקום אחד: מתאים לשיפוצים קטנים ולוועדי בתים.', 9, 4, 140),
    (18, 'demo-ha-technai', 'הטכנאי של השרון', ARRAY['00000000-0000-7000-8000-00000000c001', '00000000-0000-7000-8000-00000000c003']::uuid[], ARRAY['00000000-0000-7000-8000-00000000d002', '00000000-0000-7000-8000-00000000d001', '00000000-0000-7000-8000-00000000d003', '00000000-0000-7000-8000-00000000d004']::uuid[],
     'מזגנים וחשמל לבית: התקנת מזגן כולל נקודת חשמל, תיקונים ותחזוקה שנתית.', 16, 6, 450),
    (19, 'demo-galim', 'גלים מערכות מים', ARRAY['00000000-0000-7000-8000-00000000c002']::uuid[], ARRAY['00000000-0000-7000-8000-00000000d004', '00000000-0000-7000-8000-00000000d001']::uuid[],
     'מערכות טיהור מים, מרככי מים והתקנת ברזי מים חמים וקרים.', 6, 2, 45),
    (20, 'demo-kesher-hashmal', 'קשר חשמל', ARRAY['00000000-0000-7000-8000-00000000c003']::uuid[], ARRAY['00000000-0000-7000-8000-00000000d001']::uuid[],
     NULL, 1, 1, 3);

INSERT INTO demo_price VALUES
    (1, 0, 'ביקור טכנאי', 250, NULL),
    (1, 1, 'ניקוי מזגן עילי', 200, 300),
    (1, 2, 'התקנת מזגן עילי', 900, 1500),
    (2, 0, 'בדיקת גז ומילוי', 350, 550),
    (3, 0, 'ביקור טכנאי', 220, NULL),
    (3, 1, 'החלפת קבל', 300, 450),
    (5, 0, 'התקנת מזגן עילי', 1000, 1400),
    (6, 0, 'ביקור טכנאי', 200, NULL),
    (7, 0, 'פתיחת סתימה', 300, 500),
    (7, 1, 'איתור נזילה', 600, 900),
    (8, 0, 'החלפת ברז', 250, 400),
    (10, 0, 'החלפת גוף חימום', 350, 500),
    (10, 1, 'דוד שמש חדש', 2500, 4200),
    (11, 0, 'פתיחת סתימה', 280, NULL),
    (12, 0, 'ביקור ואבחון', 200, NULL),
    (13, 0, 'ביקור חשמלאי', 280, NULL),
    (13, 1, 'החלפת לוח חשמל', 2200, 3800),
    (14, 0, 'התקנת גוף תאורה', 150, 250),
    (16, 0, 'עמדת טעינה לרכב', 2800, 4500),
    (17, 0, 'שעת עבודה', 220, NULL),
    (18, 0, 'ביקור טכנאי', 250, NULL),
    (18, 1, 'נקודת חשמל למזגן', 450, 700),
    (19, 0, 'התקנת מערכת טיהור', 900, 1600);


INSERT INTO organizations.organizations (id, slug, display_name, status, created_at, updated_at)
SELECT ('00000000-0000-7000-9000-' || lpad(n::text, 12, '0'))::uuid, slug, display_name, 'active',
       now() - make_interval(days => days_listed + 3), now()
FROM demo_business
ON CONFLICT (id) DO NOTHING;

-- Every business has a billing account from its creation (BillingService.OpenForNewStudioAsync); the billing reads join it.
INSERT INTO billing.billing_accounts (organization_id, created_at, updated_at)
SELECT ('00000000-0000-7000-9000-' || lpad(n::text, 12, '0'))::uuid, now(), now()
FROM demo_business
ON CONFLICT (organization_id) DO NOTHING;

INSERT INTO billing.subscriptions (organization_id, id, plan_version_id, state, trial_ends_at, created_at, updated_at)
SELECT ('00000000-0000-7000-9000-' || lpad(n::text, 12, '0'))::uuid, ('00000000-0000-7000-9100-' || lpad(n::text, 12, '0'))::uuid,
       (SELECT id FROM billing.plan_versions ORDER BY id LIMIT 1), 'trialing', now() + interval '30 days', now(), now()
FROM demo_business
WHERE NOT EXISTS (SELECT 1 FROM billing.subscriptions s WHERE s.organization_id = ('00000000-0000-7000-9000-' || lpad(n::text, 12, '0'))::uuid);

INSERT INTO marketplace.businesses (organization_id, about, years_in_business, verification_status, listed, created_at, updated_at)
SELECT ('00000000-0000-7000-9000-' || lpad(n::text, 12, '0'))::uuid, about, years, 'approved', true,
       now() - make_interval(days => days_listed + 3), now()
FROM demo_business
ON CONFLICT (organization_id) DO NOTHING;

INSERT INTO marketplace.business_trades (organization_id, trade_id)
SELECT ('00000000-0000-7000-9000-' || lpad(n::text, 12, '0'))::uuid, unnest(trades) FROM demo_business
ON CONFLICT DO NOTHING;

INSERT INTO marketplace.business_cities (organization_id, city_id)
SELECT ('00000000-0000-7000-9000-' || lpad(n::text, 12, '0'))::uuid, unnest(cities) FROM demo_business
ON CONFLICT DO NOTHING;

INSERT INTO marketplace.price_lines (organization_id, id, label, price_from_ils, price_to_ils, position)
SELECT ('00000000-0000-7000-9000-' || lpad(p.n::text, 12, '0'))::uuid,
       ('00000000-0000-7000-9200-' || lpad((p.n * 100 + p.position)::text, 12, '0'))::uuid,
       p.label, p.price_from, p.price_to, p.position
FROM demo_price p
ON CONFLICT DO NOTHING;

INSERT INTO media.media_objects (organization_id, id, purpose, owner_id, status, content_type, declared_bytes, created_by, created_at, updated_at)
SELECT org, ('00000000-0000-7000-9300-' || lpad((b.n * 100 + k)::text, 12, '0'))::uuid, 'studio_cover', org, 'ready', 'image/webp', 1000,
       org, now(), now()
FROM demo_business b
CROSS JOIN LATERAL (SELECT ('00000000-0000-7000-9000-' || lpad(b.n::text, 12, '0'))::uuid AS org) o
CROSS JOIN LATERAL generate_series(1, b.pictures) k
ON CONFLICT DO NOTHING;

INSERT INTO marketplace.business_pictures (organization_id, media_id, position)
SELECT ('00000000-0000-7000-9000-' || lpad(b.n::text, 12, '0'))::uuid,
       ('00000000-0000-7000-9300-' || lpad((b.n * 100 + k)::text, 12, '0'))::uuid, k - 1
FROM demo_business b CROSS JOIN LATERAL generate_series(1, b.pictures) k
ON CONFLICT DO NOTHING;

-- The directory rows, as DirectoryIndex writes them: ranking v1 with no reviews and no reply data yet, so
-- 0.84 * 0.6 + 0.5 * 0.25 + completeness * 0.15, plus 0.05 while listed for under 30 days.
DELETE FROM marketplace.directory_entries WHERE organization_id IN
    (SELECT ('00000000-0000-7000-9000-' || lpad(n::text, 12, '0'))::uuid FROM demo_business);

INSERT INTO marketplace.directory_entries (
    organization_id, slug, display_name, summary, cover_media_id, rating_avg, rating_count, years_in_business, verified,
    price_from_ils, response_minutes_p50, rank_score, listed_since, updated_at)
SELECT org, b.slug, b.display_name,
       CASE WHEN b.about IS NULL THEN NULL
            WHEN length(b.about) <= 160 THEN b.about
            ELSE left(b.about, 159) || '…' END,
       ('00000000-0000-7000-9300-' || lpad((b.n * 100 + 1)::text, 12, '0'))::uuid,
       NULL, 0, b.years, true,
       (SELECT min(coalesce(p.price_from, p.price_to)) FROM demo_price p WHERE p.n = b.n),
       NULL,
       round(0.504 + 0.125
             + ((CASE WHEN b.about IS NULL THEN 0 ELSE 1 END)
                + (CASE WHEN EXISTS (SELECT 1 FROM demo_price p WHERE p.n = b.n) THEN 1 ELSE 0 END)
                + least(b.pictures, 6) / 6.0) / 3.0 * 0.15
             + (CASE WHEN b.days_listed < 30 THEN 0.05 ELSE 0 END), 6),
       now() - make_interval(days => b.days_listed), now()
FROM demo_business b
CROSS JOIN LATERAL (SELECT ('00000000-0000-7000-9000-' || lpad(b.n::text, 12, '0'))::uuid AS org) o;

INSERT INTO marketplace.directory_trade_city (organization_id, trade_id, city_id)
SELECT ('00000000-0000-7000-9000-' || lpad(n::text, 12, '0'))::uuid, t, c
FROM demo_business, unnest(trades) t, unnest(cities) c
ON CONFLICT DO NOTHING;

-- Task TRUST-1: electricians need an approved licence to be listed (rule R-1). Fictional licences, a placeholder in place
-- of the encrypted number, valid for a year; the directory card shows the "מורשה" label as the rebuild writes it.
INSERT INTO marketplace.business_licences (organization_id, id, trade_id, licence_type, number_enc, key_version, holder_name, expires_on, status,
                                           submitted_at, decided_at, created_at, updated_at)
SELECT ('00000000-0000-7000-9000-' || lpad(n::text, 12, '0'))::uuid, ('00000000-0000-7000-9400-' || lpad(n::text, 12, '0'))::uuid,
       '00000000-0000-7000-8000-00000000c003', 'רישיון חשמלאי', '\x00', 1, 'בעל רישיון לדוגמה', current_date + 365, 'approved',
       now(), now(), now(), now()
FROM demo_business
WHERE '00000000-0000-7000-8000-00000000c003'::uuid = ANY (trades)
ON CONFLICT DO NOTHING;

UPDATE marketplace.directory_entries SET licence_label = 'רישיון חשמלאי'
WHERE organization_id IN (SELECT organization_id FROM marketplace.business_licences WHERE status = 'approved'
                          AND id::text LIKE '00000000-0000-7000-9400-%');

COMMIT;
