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

No plan limits the number of users of a business (owners, admins, staff): there is no `staff.max` and no Team plan
(decision P-9, 2026-12-25; migration `0140_no_seat_limits.sql`).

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

## 8. As built (task M-9, 2026-12-24)

Decision D-4: the adapter is built with a fake provider now; Grow or PayPlus is connected later.

- **Plans** (migration `0109_plans.sql`): `trial` (0, 30 days, not sold), `founders` (4900 agorot, `price.locked`),
  `pro` (6900), monthly, VAT included. Entitlements: `directory.listed`, `inquiries.enabled`, `reviews.enabled`,
  `review_requests.max` (20 trial, 100 paid), `report.monthly`, `areas.max` (1), `price.locked`. Migration
  `0140_no_seat_limits.sql` (P-9, 2026-12-25) removed `staff.max` from every plan and operator override and retired
  the `team` plan (12900): a Team subscription or a change scheduled to Team moves to `pro`, open Team checkouts are
  canceled, and the Team version is deleted (or kept hidden when invoices or checkouts refer to it). Invitations and
  role changes are never limited by the plan; the console shows "תפקידים" to owners and admins on every plan. The Tempo `pilot` plan is gone;
  live pilot subscriptions moved to a 30-day trial. The founders cap (50) counts live and scheduled founders
  subscriptions of businesses sharing a service area (`cities.area_slug`); a business with no city cannot take it.
- **States.** `grace` is not used: a failed renewal makes `past_due` with `grace_ends_at` = +7 days, retried every
  2 days up to 3 times; the business stays listed (R-1 now accepts `past_due`, R-2), then the daily job makes it
  `restricted` (hidden; console writes answer 402 except paying, cancelling, resuming and the docs/28 allowlist).
  An unpaid trial becomes `restricted` at its end; `restricted` for 90 days becomes `canceled`. Every change writes
  `billing.subscription_events`, an audit entry, and recomputes R-1 (`MarketplaceService.StoreListingAsync`).
- **Choosing a plan** (`POST .../billing/plan`): no saved card or not `active` → the provider's hosted page
  (`billing.checkout_sessions`); paying during the trial keeps its free days (the paid month starts at the trial's
  end). On `active` with a saved card: a dearer plan now, the prorated difference charged at once; a cheaper plan at
  the end of the paid month (`pending_plan_version_id`). Choosing the current plan withdraws a scheduled change.
  Cancel takes effect at the end of the period; resume withdraws it; a canceled business pays again into a new
  subscription row.
- **Provider adapter** (`Modules/Billing/Providers`): `IPaymentProvider` (CreateCheckout, Charge, Cancel,
  ParseWebhook). `FakePaymentProvider`: the hosted page is the console's `/pay/fake/{token}` (no card fields; pay,
  decline, leave, or save a card whose renewals fail); outcomes arrive as HMAC-signed webhooks
  (`X-Fake-Signature`, key `PROMARKET_FAKE_PAYMENTS_SECRET` or random per process). `GrowPaymentProvider` and
  `PayPlusPaymentProvider` are shapes with the D-4 steps as comments, never enabled. `PROMARKET_PAYMENT_PROVIDER`:
  `fake` by default locally, on dev and in tests, `manual` elsewhere (checkout answers 503
  `billing.provider_unavailable`; operators record payments). `fake` set anywhere else (staging, production, or a
  Lambda without an environment name) stops the API and the worker at startup (SEC-1 F-2): its hosted page is anonymous.
- **Webhooks**: `POST /api/v1/webhooks/billing/{provider}`, written to `billing.webhook_inbox` (unique per provider
  event) and applied in the same transaction (no queue locally; a deployed real provider may hand rows to the worker).
- **Payment history**: `billing.invoices` (subscription, proration, credit, manual; paid, failed, credited) with the
  provider's document number and URL. ProMarket issues no tax documents.
- **Lead guarantee**: at each paid renewal of a listed business, zero inquiries (task M-5's `marketplace.inquiries`,
  in its trades and cities, during the period) adds a `billing.credits` row (unique per period), an audit entry and an
  in-app notice to the owners; the credit pays the renewal (an invoice of kind `credit`). With no inquiry table or
  grant the job decides nothing. Operators grant the same credit by hand.
- **Jobs and operators**: the worker's `billing.daily` message (EventBridge Scheduler, 04:15 Israel time, free tier);
  operator routes `GET /platform/subscriptions`, set plan, record payment, grant credit, run the job, and (fake
  provider only) simulate `renewal_due`, `payment_succeeded`, `payment_failed`. Console: `/o/:slug/billing`
  (owner acts, admin reads) and `/operator/subscriptions`.

## 9. Contact clicks are not inquiries (task CONTACT-1, 2026-12-25)

The "התקשרו" and WhatsApp taps on a public page (docs/52 section 7.1) are counted for the owner's information only.
They do **not** count as inquiries for the lead guarantee (section 4) and do not feed rule R-7 (answer time and pause):
a call or a WhatsApp chat happens outside the platform, so the platform cannot see whether it was answered or even
that a customer was real. **Owner decision needed:** keep it so (a business that gets calls but no inquiries still
earns the credit), or later count a tap as a lead with a cap per address. The code keeps the two apart, so changing
the choice touches only the guarantee query.
