# Reviews and Trust LLD

> **Status:** Built in task M-8 (2026-12-24); section 8 lists where the build differs from the draft.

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

## 8. As built (task M-8, migration `0108_reviews.sql`)

- **Tenancy.** The tables use `organization_id` (not `tenant_id`) with RLS for the app role, like every other tenant
  table. A customer writes inside the business's tenant (the API sets `app.organization_id` from the review link), as
  joining by link does. The platform role reads the link by token (never the phone hash or the business's label for
  the customer), the reviews and reports, and may change only a review's status, a report's decision and a
  business's verification decision.
- **Review requests.** `review_requests` also holds `source` (`review_request` or `inquiry`), `phone_last4`,
  `customer_label` (the business's private name for the customer), `customer_account_id` (inquiry links), `inquiry_id`
  and `expires_at` (30 days). The phone is HMAC-SHA256 keyed by the business, so hashes never match across
  businesses. Up to 20 requests a business in 30 days; one open link per phone; none within 90 days of that phone's
  review. The link is `<client app>/r#<token>`, shown once; the console shares it from the professional's own
  WhatsApp, SMS or clipboard until the WhatsApp channel (M-7) sends it.
- **Verified customer.** An account with a verified phone (phone sign-in, M-6) that sends no phone is matched by that
  phone against the hash, and the form does not ask for it (QA polish, 2026-12-25); otherwise, and when the link went
  to another number, the customer types the phone the link was sent to and it must match the hash; a typed number that
  another account has verified by a code is refused like a wrong number (SEC-1 F-3), and one link takes at most 10
  writes an hour from any account (30 an hour per address); an inquiry link (section 3.1) works only for its customer's account.
  `IReviewService.IssueForInquiryAsync` issues it. As wired on the integration stack (migration
  `0120_marketplace_wiring.sql`): the Worker's daily run (`retention.daily`, no schedule of its own) issues one link
  per inquiry 7 days after `done_at` (marked won) or 14 days after an inquiry still `new`, `contacted` or `quoted`,
  within a 30-day catch-up window, and writes a `review.request` notice (inbox and push) to the customer. The token is
  not kept: the inquiry shows `reviewAvailable`, and `POST /me/inquiries/{id}/review-link` hands its customer a fresh
  token (the link is bound to the account, so rotating it leaks nothing), which opens `/r#<token>`.
- **Reviews.** Writer shown as first name and initial, copied when written; deleting the account clears it ("former
  customer"). The business's own team cannot review it. Same-day duplicates are refused by a unique index on
  `created_on`; the 90-day rule is checked under an advisory lock. Statuses: `published`, `held` (reported for
  personal data, hidden until decided) and `hidden_by_operator`.
- **Rating.** The view `marketplace.business_ratings` (published reviews only: count, overall and the four means)
  feeds the public page's `rating` and is the input for the directory's Bayesian average (docs/54). Writing a review,
  a report that holds one, an operator's moderation decision and an operator's verification decision refresh the
  business's directory row in the same transaction.
- **Moderation.** The operator decides per review (`publish` or `hide`), which closes all its open reports; audited as
  `review.moderated` without the text.
- **Verification.** `registration_number_enc` and `licence_number_enc` with `verification_key_version`,
  `verification_submitted_at`, `verification_decided_at` and `verification_note` (the reason the owner sees). Key:
  `VERIFICATION_DATA_KEY_V{n}` (base64) or an SSM SecureString under `VERIFICATION_DATA_KEY_PARAMETER_PREFIX`; a local
  run with neither uses a fixed development key, and any other environment fails closed (503). Opening a case is
  audited. Approval recomputes rule R-1 at once; rejection and suspension need a reason.
- **Pre-screening (task OPS-2, 2026-12-25, no migration).** The owner's registration number must pass the Israeli
  check digit (`IsraeliIdNumber`, ת.ז / ע.מ / ח.פ, 8 digits padded to 9) or `POST .../business/verification` is 400
  `verification.registration_check_digit` and nothing reaches the operator. A review whose text holds a link, an
  e-mail address, an Israeli phone number or a word of the short Hebrew and English blocklist (`ReviewTextScreen`, in
  code) is written as `held` instead of `published`, audited as `review.held_by_screen` (reason only, never the text);
  it stays out of the public page and the rating until the operator publishes or hides it. The moderation queue
  (`GET /platform/marketplace/review-reports`) lists held reviews without a report too. The customer's response does
  not say the review is held (open item).
- **The operator's queue (OPS-2).** `GET /api/v1/platform/queue` returns one entry per kind, always all six, with a
  count and the oldest item's age: `verifications` (pending with numbers), `reviews` (held or with an open report),
  `ideas` (new), `subscriptions` (`past_due` or `restricted`), `webhooks` (inbox rows with an error, or unprocessed for
  over 10 minutes) and `unlisted` (active businesses 7 days old or more that are not listed). admin-web's
  `/operator/queue` ("ממתין לטיפול") is the landing tab and each row opens the screen that handles it; "הכל טופל"
  when nothing waits. Counts and ages only, no personal data.
- **Share kit (OPS-2).** Console `/o/<slug>/share` ("שיתוף הדף", owner): the public page link (`VITE_CLIENT_URL`),
  copy, WhatsApp with a Hebrew text, a QR code downloadable as PNG, a "rated on ProMarket" badge (HTML snippet with the
  current rating) and a shortcut to review requests (`/reviews?tab=requests`). No source parameter: the public page
  does not read one yet.
