# Professional Subscription and Payments LLD

> **Status:** Draft, 2026-12-24. Extends docs/28 (billing and entitlements), which is kept as the base.

## 1. What changes from docs/28

docs/28 already has plans, subscription states, entitlements, restricted mode, a provider adapter interface,
webhooks and reconciliation, and ships a free `pilot` plan. ProMarket adds its own plans, the lead guarantee, and the
first real provider adapter. No payment provider is connected before phase 2 (P-5): until 20 businesses pay,
payments are taken by hand (a payment link or Bit) and an operator marks the subscription active.

## 2. Plans (seed data in the migration)

| Plan key | Monthly ILS | Entitlements |
|---|---|---|
| `trial` | 0, 30 days | `directory.listed`, `inquiries`, `reviews`, `review_requests` (20), `report.monthly` |
| `founders` | 49 | same as `pro`; `price_locked = true`; at most 50 per area (checked when assigned) |
| `pro` | 69 | `directory.listed`, `inquiries`, `reviews`, `review_requests` (100 a month), `report.monthly` |
| `team` | 129 | `pro` + `staff` (5) + `areas` (3) |

## 3. States and the directory

The docs/28 states are used unchanged: `trialing`, `active`, `past_due`, `restricted`, `canceled`. The directory
listing rule R-1 (docs/51) reads the entitlement `directory.listed`, which is present in `trialing` and `active` and in
the first 7 days of `past_due`. Cancelling takes effect at the end of the paid month; the page stays reachable by its
link but leaves the directory.

## 4. Lead guarantee

A daily Worker job (Tempo Scheduler pattern, $0) checks each `active` business on its renewal date: if it received no
inquiry in a listed trade and city during the period, it adds a one-month credit (`billing.credits`), records an audit
entry and notifies the owner. An operator can grant the same credit by hand.

## 5. Provider adapter

- Candidates: Grow (one "Light API" for payment pages, saved tokens, recurring charges and webhooks; server-side
  only) and PayPlus (recurring payments with automatic retries). The choice is open decision D-4.
- Card data never touches ProMarket (PCI SAQ A, as Tempo docs/38 section 2.2): the customer types the card on the
  provider's page; we store the provider's customer and token ids only.
- Webhooks are verified, idempotent by provider event id, and write through the docs/28 webhook intake.
- Invoices: the provider's invoice service (Grow works with Morning / Green Invoice). ProMarket issues no tax
  documents itself.

## 6. Phase 3 option: paid extra leads (P-3)

Not built at launch. When an area has enough demand: a business on `pro` may buy extra inquiries at a fixed price per
trade, each inquiry goes to at most two businesses, an invalid inquiry (fake, out of area, unreachable) is credited back
on a simple report, and a monthly cap protects the budget. It needs its own LLD before building.

## 7. Tests

Plan seeding, entitlement reads per state, the founders cap per area, the lead-guarantee job (with and without
inquiries, duplicate runs), webhook idempotency and signature failures.
