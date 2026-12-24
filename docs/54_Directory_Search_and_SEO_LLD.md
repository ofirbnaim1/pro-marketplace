# Directory, Search and SEO LLD

> **Status:** Draft, 2026-12-24

## 1. Why a read model

Tempo isolates each tenant; nothing reads across tenants. The directory must list businesses from many tenants on one
page, fast and without a tenant context. So it reads a dedicated public read model that holds only public fields and is
written by the Worker. It is the only cross-tenant read path in the system.

## 2. Tables

```sql
create table marketplace.directory_entries (
  organization_id uuid primary key, -- the business (its organization), as in every tenant table
  slug text not null, display_name text not null,
  logo_media_id uuid, cover_media_id uuid,
  rating_avg numeric(3,2), rating_count int not null default 0,
  years_in_business int, verified boolean not null,
  price_from_ils int, response_minutes_p50 int,
  updated_at timestamptz not null);

create table marketplace.directory_trade_city (
  organization_id uuid not null, trade_id uuid not null, city_id uuid not null,
  rank_score numeric not null,
  primary key (trade_id, city_id, organization_id));
create index on marketplace.directory_trade_city (trade_id, city_id, rank_score desc);
```

Rows exist only for listed businesses (rule R-1). The Worker upserts or deletes them on
`marketplace.business.listed_changed`, `marketplace.review.published`, and a nightly full rebuild that also repairs
drift. As in docs/52 section 3 there is no separate public database role: the anonymous routes read these tables as
the platform role (`DatabaseRole.Platform`), and the integration tests assert the JSON keys so no person data leaks.

## 3. API

`GET /api/v1/public/directory?trade=<slug>&city=<slug>&cursor=` returns up to 20 entries with keyset paging on
`(rank_score, organization_id)`. Cache: `public, max-age=60`. Rate limits as Tempo D24.

## 4. Ranking (v1, simple and explainable)

`rank_score = bayesian_rating * 0.6 + response_score * 0.25 + completeness * 0.15`, where `bayesian_rating` pulls a
business with few reviews toward the area average, `response_score` falls with the median minutes to first reply, and
`completeness` counts pictures, price lines and about text. Paid placement does not exist (P-1). A business paused by
rule R-7 is not listed.

## 5. SEO pages

The customer app is a Vite SPA, which search engines index poorly. Trade and city pages and business pages are
rendered on the edge by the Cloudflare Pages worker that the client app already has (`apps/client-web/public/_worker.js`,
used by Tempo for link previews):

- `GET /<trade>/<city>` and `/p/<slug>`: the worker fetches the public API (`/p/<slug>` reads
  `GET /api/v1/public/businesses/{slug}`, built in M-2), returns full HTML with the list or page,
  `<title>`, meta description, canonical URL, Open Graph tags and JSON-LD (`LocalBusiness`, `AggregateRating`), then
  the SPA hydrates.
- `GET /sitemap.xml` lists every trade and city pair with at least one listed business, and every business page.
- `robots.txt` allows the public pages and disallows `/me` and the console.
- Cost stays $0: Cloudflare Pages Functions free tier.

## 6. Tests

Read-model writer: idempotent upserts, delete on unlisting, rebuild equals incremental. API: paging stability, cache
headers, JSON keys. Worker: snapshot tests of the rendered HTML, escaping of business-supplied text.
