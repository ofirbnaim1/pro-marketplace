# Inquiries, Messaging and Phone Sign-In LLD

> **Status:** Draft, 2026-12-24. Builds on docs/30 (communications) and docs/36 (own sign-in screen).

## 1. Inquiry

A customer contacts one chosen business (P-2). An inquiry belongs to that business's tenant.

```sql
create table marketplace.inquiries (
  tenant_id uuid not null, id uuid not null,
  customer_account_id uuid not null,
  trade_id uuid not null, city_id uuid not null,
  description text not null, urgency text not null,   -- today | this_week | flexible
  neighbourhood text,
  status text not null default 'new',                 -- new | contacted | quoted | won | lost | closed
  first_reply_at timestamptz, created_at timestamptz not null default now(),
  primary key (tenant_id, id));

create table marketplace.inquiry_messages (
  tenant_id uuid not null, inquiry_id uuid not null, id uuid not null,
  author text not null,                               -- customer | business
  body text, media_id uuid, created_at timestamptz not null default now(),
  primary key (tenant_id, inquiry_id, id));
```

- The customer reads their inquiries across businesses through a customer-scoped query on `customer_account_id`,
  run by a dedicated role with RLS on that column, never by switching tenant contexts in a loop.
- Rate limits: at most 5 inquiries per customer per day and 2 per business per customer per week.
- Rule R-7 (pause after three unanswered in 24 hours) is evaluated by the Worker.

### 1.1 As built (task M-5, migration `0105_inquiries.sql`)

- The tables carry `organization_id` (the tenancy column), not `tenant_id`, and add what the chat needs:
  `customer_person_id` (the customer as a person of the business, source `inquiry`, made on the first inquiry with
  the account's name and email: what rule R-6 lets the business see), `preferred_time`, `last_message_at`,
  `customer_read_at` and `business_read_at` (the read receipts; unread = the other side's messages after them),
  `done_at` (set when the business marks `won`, for the review request seven days later) and `closed_at`. Messages
  have `author_account_id`. Account deletion sets the account columns to NULL; organization removal deletes the rows.
- The description is also the chat's first message, so both sides read one thread.
- Customer-side reads use the app role with row-level security on `customer_account_id = app.user_account_id`
  (as `people.people` does), instead of a dedicated database role; every write runs inside the business's tenant as
  the customer's account. The business side always names its tenant in its statements as well.
- Statuses: `new` until the first answer, which sets `contacted` and `first_reply_at`; the business sets
  `contacted`, `quoted`, `won`, `lost` or `closed` (`inquiries.manage`: owner, admin, staff); the customer may close.
  A closed inquiry takes no messages until the business sets another status.
- Limits: 5 inquiries per customer per day and 2 per business per customer per week, counted from the rows under an
  advisory lock per customer (429 `inquiry.daily_limit`, `inquiry.business_limit`); 20 new inquiries an hour per
  address and 120 messages an hour per account (`identity.rate_counters`). No inquiry to one's own business.
- Notifications through the docs/30 pipeline (inbox and push): `inquiry.new` to every active owner, admin and staff
  member; `inquiry.message` to them for the first customer message they have not read; `inquiry.reply` to the
  customer's person for the first answer they have not read. WhatsApp (M-7) and email (D-1) are not routed yet.
- For reviews (M-8): `IInquiryFacts.HasInquiredAsync` and `LatestInquiryAsync` (organization, customer account).
- Not built yet: pictures in the chat (the `media_id` column and `photoUrl` field exist; uploads need a customer
  path in the Media module), rule R-7's Worker job, R-3's verified phone (until M-6 any signed-in account may send),
  and the 24-month retention and export/erase of messages.

## 2. Notifications

The docs/30 router is reused: inbox, web push, quiet hours, preferences and templates. New kinds:
`inquiry.new` (to the business), `inquiry.reply` (to the customer), `review.request`, `review.published`,
`subscription.trial_ending`.

### 2.1 WhatsApp channel

docs/30 section 4.4 planned WhatsApp as a later channel; ProMarket needs it at launch because professionals live in
WhatsApp. Implementation: a new channel adapter behind the docs/30 delivery queue, calling the WhatsApp Cloud API with
approved Utility templates (new inquiry, reply, review request). Per Meta's Israel rate card (October 2026) a utility or
authentication template costs about $0.0053, and service replies are free up to 1,000 a month. This is the first
running cost; it starts in phase 1 only with the owner's approval (P-5).

## 3. Phone sign-in (open decision D-2)

Tempo signs in with email and password or passkey through Cognito (docs/36) and decided "no SMS". ProMarket customers
and professionals expect a phone number and a code. Options:

| Option | How | Cost | Notes |
|---|---|---|---|
| A. Cognito SMS OTP | Cognito `USER_AUTH` with `SMS_OTP`, phone as username | SMS price per message through SNS | Fewest moving parts; uses the existing sign-in screen |
| B. WhatsApp code | Custom auth challenge (Cognito Lambda triggers) sending an authentication template | About $0.0053 a code | Cheaper, but needs the custom challenge Lambdas |
| C. Email code first | Keep docs/36 as is, add phone later | $0 after SES domain | Slower start for customers |

Recommendation: B for customers and professionals, with A as fallback when WhatsApp delivery fails. The owner decides
before phase 2.

## 4. Privacy

The customer's phone is shown to the business only after an inquiry (rule R-6). Messages and pictures are deleted 24
months after the inquiry closes (Tempo retention job, new policy). Export and erase (Tempo docs/27) include inquiries,
messages and reviews; an erased customer's reviews stay as "former customer".
