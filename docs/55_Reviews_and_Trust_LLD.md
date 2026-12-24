# Reviews and Trust LLD

> **Status:** Draft, 2026-12-24

## 1. Principles

Trust is the product. Ratings come only from customers with a verified phone and a real link to the business (rule
R-4). Good and bad reviews are both shown. A business cannot edit or delete a review (rule R-5).

## 2. Tables

```sql
create table marketplace.reviews (
  tenant_id uuid not null, id uuid not null,
  customer_account_id uuid not null,
  source text not null,              -- 'inquiry' | 'review_request'
  inquiry_id uuid, request_id uuid,
  score_quality smallint not null check (score_quality between 1 and 5),
  score_price smallint not null check (score_price between 1 and 5),
  score_time smallint not null check (score_time between 1 and 5),
  score_attitude smallint not null check (score_attitude between 1 and 5),
  text text, status text not null default 'published', -- published | hidden_by_operator
  business_reply text, business_replied_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (tenant_id, id));
create unique index on marketplace.reviews (tenant_id, customer_account_id, (date_trunc('day', created_at)));

create table marketplace.review_requests (
  tenant_id uuid not null, id uuid not null, token_hash bytea not null,
  phone_hash bytea not null, sent_at timestamptz not null, used_at timestamptz,
  primary key (tenant_id, id));

create table marketplace.review_reports (
  tenant_id uuid not null, review_id uuid not null, reason text not null,
  reported_by text not null, created_at timestamptz not null default now(),
  decided_at timestamptz, decision text, primary key (tenant_id, review_id, created_at));
```

The 90-day limit per customer and business (rule R-4) is checked in the service; the index stops same-day duplicates.

## 3. Where reviews come from

1. **After an inquiry:** 7 days after the business marks it won, or 14 days after the inquiry if nobody marked it, the
   customer gets a WhatsApp or push message with a link.
2. **Review request:** the business sends a link to a past customer (manually, or from a CSV import using the Tempo
   importer). The link carries a single-use token in the fragment (Tempo D12) and works only with the phone number it
   was sent to. These reviews show a small "invited by the business" label.

## 4. Score and display

The overall score is the mean of the four parameters. The business page shows the overall score, the count and the
four parameters; the directory uses the Bayesian average (docs/54 section 4).

## 5. Business verification

Operators check the business registration number and, for licensed trades, the licence number against public
registries by hand at launch. Numbers are stored with field-level encryption (ADR-0026). The "verified" mark appears
only after approval. A suspended business leaves the directory at once.

## 6. Moderation

A business or a customer may report a review (abuse, not a customer, personal data). Operators decide within 3 days;
the review stays visible meanwhile unless it contains personal data. Every decision is audited.

## 7. Legal

Reviews are opinions of identified customers; the terms of use and privacy policy (docs/58 task L-1) cover publishing
them, the right to reply, and removal requests. A lawyer reviews the wording before launch.
