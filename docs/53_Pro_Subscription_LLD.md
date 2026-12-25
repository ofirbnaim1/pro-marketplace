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

### Referrals and lifecycle nudges (GROW-2, 2026-12-25, migration `0180_referrals_and_nudges.sql`)

The owner keeps no marketing or operations staff, so growth and follow-up run by themselves.

- **Referral code.** `billing.referral_codes`: one stable code per business (8 characters, no 0/O/1/I/L), made on the
  first `GET /organizations/{id}/billing/referrals` (`billing.view`). The invite link is the console's address with
  `?ref=CODE`. admin-web keeps a `?ref=` found on any address in `localStorage` (`promarket.referral`, 30 days) so it
  survives the sign-in redirect, and sends it as `referralCode` in `POST /organizations` from `/select-organization`
  (the screen that opens a new business), then forgets it.
- **Recording.** `ReferralService.RecordAsync` runs after the business is created, never fails the creation (errors are
  logged and swallowed): unknown or malformed code, a referrer that is not active, a self-referral (the caller owns, or
  opened, the referring business, so one account's second business is no referral) or an already referred business
  are ignored. One row per referred business in `billing.referrals` (`joined`), audit `billing.referral.recorded`.
- **Reward.** `SubscriptionLedger.InvoiceAsync` calls `ReferralService.OnFirstPaymentAsync` for every paid invoice
  of kind `subscription` or `manual` with an amount: checkout webhook, renewal, operator's recorded payment. While the
  referral is `joined`, the referrer gets a `billing.credits` row (reason `referral`, unique per business and referral)
  unless it already has 12 referral credits in the last 365 days (cap; the referral becomes `paid`, audit
  `billing.referral.cap_reached`); otherwise it becomes `credited`. The referred business gets a `referral_welcome`
  credit in either case. Credits are consumed by the existing renewal logic (the next renewal is paid with the oldest
  unapplied credit), so the referred business's free month is its second month. Both owners get an inbox notice and a
  push (`referral.credited`, `referral.welcome`); audit `billing.referral.credited` / `billing.referral.welcome_credited`.
  The operator's subscription list already counts unapplied credits (`creditMonths`), referral credits included.
- **Screen.** `/o/:slug/referrals` ("הזמנת בעלי מקצוע", menu entry for whoever holds `billing.view`): link, copy,
  WhatsApp share (`wa.me/?text=`, Hebrew text), months earned of 12, and the invited businesses by name and status
  (`joined` / `paid` / `credited`) only.
- **Nudges.** `LifecycleNudgeJob` runs inside the Worker's `billing.daily` message after the billing job, as the
  platform role, and writes each nudge with its `notifications.nudge_log` row (business, kind, period key) in one
  transaction, so a nudge goes out once however often the job runs. The notice goes to the business's active owners
  through `NotificationRequests` (inbox item with a link into the console, plus push by the delivery job):
  `nudge.trial_week` and `nudge.trial_soon` (trial ends in 7 days / 2 days, only while `trialing` and never paid;
  period = the trial's end date), `nudge.page_incomplete` (3 days after sign-up, still not listed, up to 30 days; lists
  R-1's missing conditions without the subscription, and without verification already in review; period `signup`),
  `nudge.inquiry_waiting` (a `new` inquiry with no reply for 24 hours, up to 7 days old; period = the inquiry id),
  `nudge.payment_failed` (state `past_due`; period = the grace end). The billing job itself sent nothing on a failed
  renewal (the console only showed a banner), so this nudge is new. Rules are pure and unit tested (`NudgeRules`).
- **Not done.** A business's operators cannot yet see which nudges were sent (audit `nudge.sent` has kind only);
  `notifications.nudge_log` has no retention job (one small row per business, kind and inquiry); the delivery job's push
  preference group for these kinds is `bookings`, so an owner who switched that group off gets the inbox notice only.
