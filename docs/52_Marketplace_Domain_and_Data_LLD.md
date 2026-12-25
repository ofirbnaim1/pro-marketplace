# Marketplace Domain, Data and API LLD

> **Status:** Draft, 2026-12-24. Builds on docs/04 (tenancy), docs/26 and 27 (identity, organizations, people),
> docs/07 (database) and docs/08 (API). Migration numbers are taken at build time.

## 1. New module

`backend/ProMarket.Platform/Modules/Marketplace` with `Domain`, `Application` and `Infrastructure`, following the
layout of the existing modules (docs/05). Endpoints in `backend/ProMarket.Api/Endpoints/Marketplace*.cs`. Contracts
under `backend/ProMarket.Contracts/Api/Marketplace` and `contracts/openapi/promarket-api.v1.yaml`; the generated
client in `packages/api-client` is refreshed in the same PR (CI checks it).

## 2. Domain

| Concept | Owner | Notes |
|---|---|---|
| Trade | Platform (global reference data) | id, slug (Latin, for URLs), Hebrew name, licensed flag |
| City | Platform (global reference data) | id, slug, Hebrew name, area id; launch area only at first |
| Business | Organization (tenant) | The Tempo organization, with marketplace fields in `marketplace.businesses` |
| Business page | Business | About, price lines, hours, pictures (Media module) |
| Service area | Business | Business × city |
| Business trade | Business | Business × trade |
| Verification | Business | Registration and licence numbers, status, operator decision |
| Inquiry | Business, created by a customer | docs/56 |
| Review | Business, written by a customer | docs/55 |
| Directory entry | Platform (cross-tenant read model) | docs/54 |

## 3. Database (schema `marketplace`)

Built in migration `0045_marketplace.sql` (task M-1), now part of the baseline `0001_baseline.sql` (docs/57 SR-6). The
tenant column is `organization_id`, as in every inherited table, so `platform_admin.delete_organization` removes a
business's rows with its organization. Tenant tables have row-level security for the app role in the pattern of the
people tags and notes tables (the current
organization only, for read and write) and a `USING (true)` policy with SELECT only for the platform role. Reference
tables (trades, cities) are global: no `organization_id`, no row-level security, SELECT for both runtime roles, and
written only by migrations. There is no separate public database role: anonymous public reads run as the platform role
(`DatabaseRole.Platform`, as `PublicStudioDirectory` does) on the reference tables now and on a dedicated read model
later (the directory, docs/54).

```sql
create table marketplace.trades (
  id uuid primary key, slug text unique not null, name_he text not null,
  licensed boolean not null default false, active boolean not null default true, position smallint not null);

create table marketplace.cities (
  id uuid primary key, slug text unique not null, name_he text not null,
  area_slug text not null, active boolean not null default true, position smallint not null);

-- The organization keeps the slug (/p/<slug>) and the display name; this row holds what only a business has.
create table marketplace.businesses (
  organization_id uuid primary key references organizations.organizations(id),
  about text, years_in_business smallint,
  verification_status text not null default 'pending', -- pending | approved | rejected | suspended
  listed boolean not null default false, -- computed by rule R-1, written by the service
  created_at timestamptz not null, updated_at timestamptz not null, version bigint not null default 0);

create table marketplace.business_trades (organization_id uuid, trade_id uuid, primary key (organization_id, trade_id));
create table marketplace.business_cities (organization_id uuid, city_id uuid, primary key (organization_id, city_id));

create table marketplace.price_lines (
  organization_id uuid not null, id uuid not null, label text not null, price_from_ils int, price_to_ils int,
  position smallint not null, primary key (organization_id, id));

create table marketplace.business_pictures (
  organization_id uuid not null, media_id uuid not null, position smallint not null, caption text,
  primary key (organization_id, media_id),
  foreign key (organization_id, media_id) references media.media_objects (organization_id, id));
```

Migration `0102_business_page_editor.sql` (M-2 console) adds `published boolean not null default true` to
`marketplace.businesses` (the owner's switch; R-1 lists a business only while it is published, reported last as
`published` in the listing's `missing`) and the Media purpose `business_picture`: a picture of work is uploaded with
the Media module (owner = the business, `marketplace.page.edit`), and each finalized upload is appended to
`business_pictures`, up to 12 (`business.too_many_pictures`); it never replaces another picture. Order, captions
(up to 120 characters) and removal go through the business picture routes; the first picture is the directory's
cover.

Added with the tasks that need them: `registration_number_enc` and `licence_number_enc` (field-level encrypted,
ADR-0026) with verification (M-8), and `paused_until` for rule R-7 (M-5). Seeded launch data: trades `mizug-avir`,
`instalator` and `chashmal` (licensed); cities `raanana`, `kfar-saba`, `hod-hasharon` and `herzliya` in area `sharon`.

Inquiry, message and review tables are in docs/55 and docs/56; directory tables in docs/54.

## 4. Permissions (docs/27 pattern)

| Key | Owner | Staff | Customer | Operator |
|---|---|---|---|---|
| `marketplace.page.edit` | yes | no | no | no |
| `marketplace.inquiries.read` | yes | yes | own | no |
| `marketplace.inquiries.reply` | yes | yes | own | no |
| `marketplace.reviews.reply` | yes | no | no | no |
| `marketplace.reviews.write` | no | no | own, rule R-4 | no |
| `marketplace.verification.decide` | no | no | no | yes |

## 5. API

Tenant routes use the inherited tenant resolution (docs/04 section 3, `TenantRouteFilter`): they live under
`/api/v1/organizations/{organizationId}/`, and the organization in the path counts only when the signed-in account has
a live membership in it (otherwise 404, so ids cannot be probed). The business is never taken from a request body.
In the table, `/business/...` is short for `/api/v1/organizations/{organizationId}/business/...` and
`/operator/...` for the operator routes under `/api/v1/platform/...`.

| Method and path | Who | Purpose |
|---|---|---|
| `GET /api/v1/public/trades`, `/public/cities` | anyone | Reference data, cached 1 h (M-1) |
| `GET /api/v1/public/directory?trade=&city=&cursor=` | anyone | docs/54 |
| `GET /api/v1/public/businesses/{slug}` | anyone | Business page, public fields only, cached 5 min (M-2); `responseMinutes` is the directory's median reply time |
| `GET /api/v1/public/businesses/{slug}/reviews?before=` | anyone | Rating and published reviews (M-8) |
| `POST /api/v1/public/review-links/preview` | anyone | The business a review link is for (M-8) |
| `POST /api/v1/reviews` | customer | Write a review from a link (M-8) |
| `POST /api/v1/businesses/{slug}/reviews/{id}/reports` | customer | Report a review (M-8) |
| `GET /business/reviews`, `POST /business/reviews/{id}/reply`, `/reports` | owner | Reviews, one reply, report (M-8) |
| `GET/POST /business/review-requests` | owner | Review links for past customers (M-8) |
| `GET/PUT /business/page` | owner | Edit the page (M-1) |
| `PUT /business/trades`, `/business/cities` | owner | Trades and service areas (M-1) |
| `PUT /business/publication` | owner | Publish or hide a complete page (M-2 console) |
| `GET/PUT /business/pictures`, `DELETE /business/pictures/{mediaId}` | owner | Pictures of work: list, order and captions, remove (M-2 console) |
| `GET/POST /business/verification` | owner | Verification state; submit numbers (M-8) |
| `GET /business/insights?month=` | owner | Monthly report |
| `GET /operator/marketplace/verifications`, `GET .../{organizationId}`, `POST .../{organizationId}/decision` | operator | Approval queue (M-8) |
| `GET /operator/marketplace/review-reports`, `POST /operator/marketplace/reviews/{id}/decision` | operator | Moderation queue (M-8) |

The public business page (M-2) serves a published page only: rule R-1's stored `listed`, checked again at read time
(organization active, business `approved`, subscription `trialing`, `active`, `past_due` or `grace`). An unknown slug
and an unpublished page answer the same 404 `business.not_found`. It returns the slug, display name, about text, years
in business, `verified`, trades, cities, price lines and signed picture URLs with captions; never the organization id,
a person, a phone number, verification numbers or the subscription.

Public routes follow the protections of Tempo D24: rate limits per IP at the edge and in the API, a dedicated read
model read as the platform role (no new database role), and a test that asserts the JSON keys so no person data leaks.

## 6. Events (outbox, docs/16)

`marketplace.business.listed_changed`, `marketplace.inquiry.created`, `marketplace.inquiry.status_changed`,
`marketplace.review.published`, `marketplace.review.reported`. The Worker consumes them to refresh the directory
(docs/54), send notifications (docs/56) and recompute ratings (docs/55).

## 7. Tests

Unit tests for rule R-1 and R-7; integration tests through the real host for every route (the Tempo
`StudioScheduleFlowTests` pattern) including cross-tenant negatives: business A cannot read or answer business B's
inquiries, a customer cannot read another customer's inquiry, the public business page never returns phone numbers.

### 7.1 Contact phone, opening hours and favorites (tasks CONTACT-1, HOURS-1, FAV-1; migration `0190_contact_hours_favorites.sql`)

**Contact phone on the public page.** The owner sets a business contact phone in the console (`GET/PUT
/business/contact`, permission `marketplace.page.edit`) and a switch "הצג טלפון בעמוד", off by default. The number is
validated as an Israeli number (mobile, landline or VoIP) and stored as E.164 (`contact_phone`, a CHECK allows only
`+972` plus 8 or 9 digits; the switch needs a number). With the switch on, `GET /public/businesses/{slug}` returns
`phone` and the page shows "התקשרו" (`tel:`) and "WhatsApp" (`https://wa.me/972...`) beside the inquiry button, on a
phone and on a computer. **Why this does not break rule R-6:** R-6 protects the *customer's* phone number (a business
sees it only after an inquiry). The business's own number is the owner's choice to publish, like its name; the page
returns it only when the owner turned the switch on. Each tap is an anonymous contact event
(`POST /public/businesses/{slug}/contact-events`, body `{kind: call|whatsapp}`, 204 always, 60 per hour per address);
`marketplace.contact_events` stores organization, kind and time only (no address, no account), is read by the owner as
30-day counts and is deleted after 400 days by `PrivacyRetentionJob`.

**Opening hours.** `marketplace.business_hours` (organization, weekday 0 = Sunday, opens and closes in minutes from
midnight, 1440 = "24:00") holds at most three non-overlapping ranges per day; a day with none is closed. `GET/PUT
/business/hours` edits all seven days plus `businesses.emergency_24_7`. Times are Asia/Jerusalem wall-clock. The public
page shows the week and a "פתוח עכשיו" or "סגור" badge computed in the browser from the hours (always fresh); the
directory computes the same on the server. A business with no hours has no badge and never matches the open-now
filter. Saving refreshes the directory row (`directory_entries.emergency`) in the same transaction as other edits.

**Favorites.** `marketplace.favorites (user_account_id, organization_id, created_at)` is account-level with RLS on
`app.user_account_id`; the cascade removes the rows with the account, the export lists them (`favorites`), and the
businesses' owners never see them. Routes: `GET /me/favorites` (cards), `GET /me/favorites/slugs`, `PUT/DELETE
/me/favorites/{slug}` (idempotent, at most 200). A visitor who taps the heart is sent to sign in and the save completes
after the sign-in (the slug waits in `sessionStorage`). Screen: `/me/favorites`, entry on `/me`.

## 8. Operator numbers

Weekly: listed businesses by trade and city, inquiries, share answered within 1 hour, inquiries won, reviews,
subscriptions by state, churn. One SQL view in the Tempo reports pattern.
