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

All tenant tables have `tenant_id uuid not null` with composite foreign keys to the tenant's rows and RLS policies in
the Tempo pattern (`0040_identity_row_level_security.sql` and later). Reference tables and the directory have no
`tenant_id` and are read by the `app_public_reader` role only.

```sql
create table marketplace.trades (
  id uuid primary key, slug text unique not null, name_he text not null,
  licensed boolean not null default false, active boolean not null default true);

create table marketplace.cities (
  id uuid primary key, slug text unique not null, name_he text not null,
  area_slug text not null, active boolean not null default true);

create table marketplace.businesses (
  tenant_id uuid primary key references organizations.organizations(id),
  slug text unique not null,            -- /p/<slug>
  display_name text not null,
  about text, years_in_business int,
  verification_status text not null default 'pending', -- pending | approved | rejected | suspended
  registration_number_enc bytea,        -- field-level encrypted (ADR-0026)
  licence_number_enc bytea,
  listed boolean not null default false, -- computed by rule R-1, written by the service
  paused_until timestamptz,             -- rule R-7
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());

create table marketplace.business_trades (tenant_id uuid, trade_id uuid, primary key (tenant_id, trade_id));
create table marketplace.business_cities (tenant_id uuid, city_id uuid, primary key (tenant_id, city_id));

create table marketplace.price_lines (
  tenant_id uuid not null, id uuid not null, label text not null, price_from_ils int, price_to_ils int,
  position int not null, primary key (tenant_id, id));

create table marketplace.business_pictures (
  tenant_id uuid not null, media_id uuid not null, position int not null, caption text,
  primary key (tenant_id, media_id));
```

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

Tenant routes use the Tempo tenant resolution (docs/04): the business is taken from the signed-in membership, never
from the client.

| Method and path | Who | Purpose |
|---|---|---|
| `GET /api/v1/public/trades`, `/public/cities` | anyone | Reference data, cached 1 h |
| `GET /api/v1/public/directory?trade=&city=&cursor=` | anyone | docs/54 |
| `GET /api/v1/public/businesses/{slug}` | anyone | Business page, public fields only, cached 5 min |
| `GET /api/v1/public/businesses/{slug}/reviews?cursor=` | anyone | docs/55 |
| `GET/PUT /api/v1/business/page` | owner | Edit the page |
| `PUT /api/v1/business/trades`, `/business/cities` | owner | Trades and service areas |
| `POST /api/v1/business/verification` | owner | Submit numbers |
| `GET /api/v1/business/insights?month=` | owner | Monthly report |
| `GET/POST /api/v1/operator/verifications` | operator | Approval queue |

Public routes follow the protections of Tempo D24: rate limits per IP at the edge and in the API, a dedicated read
model, and a test that asserts the JSON keys so no person data leaks.

## 6. Events (outbox, docs/16)

`marketplace.business.listed_changed`, `marketplace.inquiry.created`, `marketplace.inquiry.status_changed`,
`marketplace.review.published`, `marketplace.review.reported`. The Worker consumes them to refresh the directory
(docs/54), send notifications (docs/56) and recompute ratings (docs/55).

## 7. Tests

Unit tests for rule R-1 and R-7; integration tests through the real host for every route (the Tempo
`StudioScheduleFlowTests` pattern) including cross-tenant negatives: business A cannot read or answer business B's
inquiries, a customer cannot read another customer's inquiry, the public business page never returns phone numbers.

## 8. Operator numbers

Weekly: listed businesses by trade and city, inquiries, share answered within 1 hour, inquiries won, reviews,
subscriptions by state, churn. One SQL view in the Tempo reports pattern.
