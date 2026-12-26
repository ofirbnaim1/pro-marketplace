# Directory, Search and SEO LLD

> **Status:** Draft, 2026-12-24. Sections 2 to 4 built in M-3 (2026-12-24); section 5 built in M-4 (2026-12-25).

## 1. Why a read model

Tempo isolates each tenant; nothing reads across tenants. The directory must list businesses from many tenants on one
page, fast and without a tenant context. So it reads a dedicated public read model that holds only public fields and is
written by the Worker. It is the only cross-tenant read path in the system.

## 2. Tables

Built in migration `0103_directory.sql` (task M-3):

```sql
create table marketplace.directory_entries (
  organization_id uuid primary key references marketplace.businesses, -- the business, as in every tenant table
  slug text not null unique, display_name text not null,
  summary text,                      -- the about text's first 160 characters, for the card and the free text
  cover_media_id uuid,               -- the first ready picture of work
  rating_avg numeric(3,2), rating_count int not null default 0,  -- hooks: written by reviews (M-8)
  years_in_business int, verified boolean not null,
  price_from_ils int, response_minutes_p50 int,                  -- response: written by inquiries (M-5)
  rank_score numeric(7,6) not null, listed_since timestamptz not null, updated_at timestamptz not null);
create index on marketplace.directory_entries (rank_score desc, slug);

create table marketplace.directory_trade_city (
  organization_id uuid not null references marketplace.directory_entries on delete cascade,
  trade_id uuid not null, city_id uuid not null,
  primary key (trade_id, city_id, organization_id));
```

The score lives on the entry only (one score per business, whatever the trade and city), so the pairs table is a
membership list. Rows exist only for businesses that are public now: rule R-1 as stored (`listed`), the organization
active, the business approved and the subscription live, the same test as the public page (M-2).

Writers (`DirectoryIndex`):

- **Incremental:** every change of the owner's page, trades or cities refreshes the business's row in the same
  transaction, as the app role (row-level security limits it to its own business). Rating and response columns are
  kept across refreshes; M-8 and M-5 update them and call the refresh to re-rank.
- **Rebuild:** the daily `retention.daily` run of the Worker rebuilds every row as the platform role, which repairs
  drift from changes outside the page (verification, subscription, organization status). The outbox events
  `marketplace.business.listed_changed` and `marketplace.review.published` can replace the daily wait later.
- **Read-time check:** the API joins the live test again, so a row that went stale between a change and the rebuild is
  never served.

As in docs/52 section 3 there is no separate public database role: the anonymous routes read these tables as the
platform role (`DatabaseRole.Platform`), and the integration tests assert the JSON keys so no person data leaks.

Local and dev data: `tools/database/seed-local-directory.sql` adds twenty fictional businesses across the launch
trades and Sharon cities; it refuses to run unless the session sets `promarket.allow_demo_seed` to `on` (never on
production).

## 3. API

- `GET /api/v1/public/directory?trade=<slug>&city=<slug>&q=<text>&minRating=<1..5>&openNow=true&emergency=true&cursor=&limit=` returns up to
  `limit` (default 20, at most 50) entries, ordered by `rank_score` descending then slug, with keyset paging on
  `(rank_score, slug)`; the cursor is opaque base64url and carries no id. Trade and city are each optional (a trade's or
  a city's landing list); an unknown one is 404 `trade.not_found` or `city.not_found`. `q` matches the name or the
  summary (case-insensitive, its own `%` and `_` searched as text). The response carries the resolved trade and city,
  the entries (slug, name, summary, signed cover URL, rating, years, verified, starting price, response minutes,
  trades, cities) and `nextCursor`. Never the organization id.
- `openNow=true` keeps businesses whose weekly hours (docs/52 section 7.1) cover the current minute in Asia/Jerusalem;
  `emergency=true` keeps businesses with the 24/7 emergency flag (`directory_entries.emergency`, partial index). They
  are separate on purpose: emergency does **not** make a business "open now", and a business with no hours is unknown,
  so it matches neither the badge nor the filter. Entries carry `emergency` and `openNow` (null when no hours); the
  60-second response cache bounds how stale a badge can be. The search form has two filter chips ("פתוח עכשיו",
  "חירום 24/7") and the URL keeps them as `openNow=1`, `emergency=1`.
- `GET /api/v1/public/directory/counts` lists every trade and city pair with at least one listed business, for the home
  page's tiles, the landing pages and the sitemap (M-4). It groups the membership rows by id before naming the pairs
  (PERF-1: 56 ms instead of 88 ms at 20,000 businesses).
- `GET /api/v1/public/directory/slugs?cursor=&limit=` lists the listed businesses' slugs only, in slug order, up to
  1,000 a page (default 1,000) with a keyset cursor (the last slug, base64url): the sitemap's list (PERF-1). Same live
  test as the search.
- Cache: `public, max-age=60`. Rate limits as Tempo D24.

## 4. Ranking (v1, simple and explainable)

`rank_score = bayesian_rating * 0.6 + response_score * 0.25 + completeness * 0.15 + newcomer * 0.05`
(`DirectoryRanking`), each part from 0 to 1:

- `bayesian_rating`: the average pulled toward a prior of 4.2 stars weighted as 5 reviews, over 5. With no reviews
  (until M-8) it is the prior.
- `response_score`: `60 / (60 + median minutes to the first reply)`, 0.5 while there is no reply data. The median
  is over the business's inquiries of the last 90 days with a reply; `DirectoryIndex` computes it, and the rating
  from `marketplace.business_ratings`, on every refresh (no stored hooks), so the daily rebuild and the incremental
  writes agree. A business's first reply to an inquiry refreshes its row.
- `completeness`: a third each for an about text, a price list and pictures of work (full marks at six).
- `newcomer`: 1 for the first 30 days after the business is first listed, so new pages are seen.

Verification is not a term, since only approved businesses are listed. Paid placement does not exist (P-1). A
business paused by rule R-7 is not listed.

## 5. SEO pages

Built in task M-4 (2026-12-25). The customer app is a Vite SPA, which search engines index poorly. Trade and city
pages and business pages are rendered on the edge by the Cloudflare Pages worker that the client app already has
(`apps/client-web/public/_worker.js`, used by Tempo for link previews):

- `GET /<trade>/<city>`, `/<trade>` and `/p/<slug>`: the worker takes the app's own `index.html` from `env.ASSETS`
  (so its `_headers`, CSP included, and its current asset names are kept) and writes into it a Hebrew `<title>`, meta
  description, canonical URL, `hreflang="he-IL"` and `x-default` alternates, Open Graph and Twitter tags and JSON-LD,
  plus a small pre-rendered body (breadcrumbs, `<h1>`, the first 20 businesses or the page's about text and price
  list) inside the empty `#root`. Every visitor gets the same HTML; React's `createRoot` replaces the body when the app
  starts (no hydration, no user-agent switch). Lists read `GET /api/v1/public/directory` (first page of 20) and
  `/directory/counts` (the count, and on `/<trade>` the links to its cities, named from `/public/cities`);
  `/p/<slug>` reads `GET /api/v1/public/businesses/{slug}` (M-2, rating M-8).
- JSON-LD: lists carry `BreadcrumbList` and `ItemList` (omitted when empty); a business carries the most specific
  schema.org home trade type of its first trade (`HVACBusiness`, `Plumber`, `Electrician`, else `LocalBusiness`) with
  name, url, description, up to three pictures, `areaServed` cities and a `priceRange`, plus `AggregateRating` only when
  it has published reviews, and a `BreadcrumbList`. No address, phone, person or review text: public fields only.
- An API 404 (unknown trade, city or business) answers 404 with the app's shell and `noindex`, so the SPA still shows
  its own "not found". A list with fewer than 3 listed businesses (`MIN_INDEXABLE_BUSINESSES`, MKT-1) is
  `noindex, follow`: served, but not offered to search engines until it fills up. A list with at least 3 published
  starting prices also carries the "how much does it cost" sentence (lowest, highest, median), in the pre-rendered
  body and in the app (docs/61 section 2). Any other API failure (5xx, 429, network) serves the plain
  app untouched.
- `GET /pros`, the professionals' landing page (MKT-1, docs/61 section 3), is pre-rendered from constant text with no
  API read. `GET /<key>.txt` answers the IndexNow key when client-web is built with `VITE_INDEXNOW_KEY`.
- `GET /sitemap.xml` is a sitemap index of `/sitemaps/places.xml` (home, `/pros`, and each trade and city pair from
  `/directory/counts` with at least 3 businesses, each such trade's landing page first) and `/sitemaps/businesses.xml` (every `/p/<slug>`, paging
  `/directory/slugs` 1,000 at a time, at most 40 pages, so 40,000 businesses, inside the free plan's 50 subrequests;
  until PERF-1 it paged the directory's cards 50 at a time, which used the Free plan's 10 ms of CPU at 1,500 businesses). `robots.txt` allows the public
  pages, disallows `/me`, `/inbox`, `/login`, `/auth/`, `/invite`, `/join`, `/r`, `/search` and `/p/*/contact`, and
  names the sitemap. The console is a separate origin.
- Edge cache (Cache API, `caches.default`, free): API reads for 120 s (directory), 600 s (counts), 3600 s (cities),
  300 s (business); sitemaps 3600 s; robots 86400 s. `index.html` is never cached by the worker, because its asset
  names change with each deploy. Signed picture URLs live an hour, so nothing carrying one is kept longer than ten
  minutes; a business's `og:image` is its first (signed) picture, so a preview cached by a chat app for longer than an
  hour loses its image.
- Routing: `_routes.json` sends `/*` to the worker except the static files and the signed-in screens (`/`, `/me`,
  `/inbox`, `/login`, `/auth/*`, `/invite`, `/join`, `/r`, `/search`, `/profile`), so those cost no Functions request.
- Cost stays $0: Cloudflare Pages Functions free tier (100,000 requests a day, ADR-0021). The API sees the worker's
  Cloudflare addresses, so an uncached crawl shares one rate-limit bucket (120 a minute); a 429 serves the plain app.

### 5.1 Opening hours and phone in the SEO head

The worker adds `openingHoursSpecification` (one entry per range, schema.org day names) and `telephone` (E.164, only
when the owner shows the phone) to the LocalBusiness JSON-LD, and pre-renders a "שעות פעילות" list in the page body.

## 6. Tests

Read-model writer: idempotent upserts, delete on unlisting, rebuild equals incremental. API: paging stability, cache
headers, JSON keys. Worker: snapshot tests of the rendered HTML, escaping of business-supplied text.
