# Inquiries, Messaging and Phone Sign-In LLD

> **Status:** Draft, 2026-12-24; section 3 decided (D-2) and built (M-6) on 2026-12-24. Builds on docs/30
> (communications) and docs/36 (own sign-in screen).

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
- Rule R-7 (pause after three unanswered in 24 hours) is evaluated by the Worker (section 1.3).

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
- Not built yet: R-3's verified phone for deployed environments (phone sign-in, section 3.5). Photos in the chat
  (section 1.2) and rule R-7 (section 1.3) are built by INQ-2. The 24-month retention and export/erase of messages
  are built by PRIV-1 (section 4).

### 1.2 Photos in the chat (task INQ-2, migration `0161_inquiry_photos_r7.sql`)

- **Who.** The inquiry's customer (no membership) and the business's members with `inquiries.manage`, in the contact
  form (after the inquiry is created) and in the chat composer on both sides. Nobody else: the customer routes find
  the inquiry through row-level security on `customer_account_id`, the business routes inside the tenant.
- **Pipeline.** The one of docs/33 section 6, with purpose `inquiry_photo` and the inquiry as owner, in the business's
  tenant: `POST /me/inquiries/{id}/photos` or `/organizations/{org}/inquiries/{id}/photos` gives an upload ticket (a
  presigned POST limited to the declared type, JPEG, PNG or WebP, and 8 MB), the app posts the file straight to
  storage, then `.../photos/{mediaId}/finalize` reads it back, accepts it only by its magic bytes (at most 12 MP)
  and writes it again as WebP at 1600 and 400 px, which drops EXIF, GPS and anything else the file carried. The
  generic `/media/uploads` refuses this purpose. For a customer's upload `created_by` is the account, for a member's
  the membership.
- **Sending.** `POST .../messages` takes `body`, `mediaIds` or both. Each photo becomes its own message (the existing
  `media_id` column) in order, and the text goes on the last; text is optional with photos. A photo must be finished,
  of this inquiry, by this uploader, and not sent before (a unique index holds that under concurrency); otherwise 400
  `message.photo_invalid`. Limits: `maxPhotosPerMessage` per send (`INQUIRY_PHOTOS_PER_MESSAGE`, 1 to 10, default
  5; returned on every conversation), 30 photos per side per inquiry (unsent uploads count, 400
  `inquiry.too_many_photos`), and the media rate of 20 uploads an hour per uploader. The notices are the same as for
  text (one per burst).
- **Reading.** Messages carry `photoUrl` (1600 px) and `photoThumbnailUrl` (400 px), presigned for six hours, only in
  that inquiry's responses. The apps show the thumbnail in the thread and the full photo in a dialog.
- **Privacy.** Exports (section 4) give every chat photo a `pictureId` and a signed `pictureUrl` valid six hours. An
  upload never sent is released by the daily run after a day (`PrivacyRetentionJob`); erasure releases the customer's
  sent and unsent photos and deletes their files; the 24-month retention releases the photos of purged messages.
  Deployed, released photos keep their S3 objects until the Worker may delete them (docs/security O-4).

### 1.3 Rule R-7: pause after three unanswered inquiries (task INQ-2, migration 0161)

docs/51: professionals who do not answer three inquiries in a row within 24 hours are paused in the directory until
they reopen. As built (`UnansweredRule`, `UnansweredInquiries`):

- **When.** In the Worker's existing daily run (`retention.daily`, no schedule of its own), before the directory
  rebuild, as the platform role, for every listed business of an active organization that is not paused.
- **The rule.** Take the business's latest three inquiries that count; pause when none of them was answered within
  its 24 hours. Answered = the first business message within 24 hours of the inquiry. Counting: only inquiries whose
  24 hours are over, from the last 30 days, created after the last resume; an inquiry the customer erased, or that
  was closed within its 24 hours without an answer (a withdrawn request, or spam the business closed), is skipped.
- **The pause.** `marketplace.businesses.unanswered_paused_at` is set and rule R-1 gains its last reason, `paused`:
  the stored `listed`, the directory row, the public page and the search follow in the same transaction. Every
  active owner gets `business.paused` (inbox and push); audit `business.paused` with the rule and the inquiry ids.
- **Back.** The owner's `POST /organizations/{id}/business/resume` (`marketplace.page.edit`, the console's "חזרה
  לחיפוש" on the page status and the dashboard), or any answer from the business in any inquiry, clears the pause,
  sets `unanswered_counted_from` to now (so the inquiries behind a pause never cause the next one) and stores R-1
  again; audit `business.resumed` with `by: owner` or `by: reply`.
- **Locally.** `pnpm dev:daily` runs the daily jobs (docs/local-run/README.md).

## 2. Notifications

The docs/30 router is reused: inbox, web push, quiet hours, preferences and templates. New kinds:
`inquiry.new` (to the business), `inquiry.reply` (to the customer), `review.request`, `review.published`,
`subscription.trial_ending`.

**A customer's preferences live on the account** (QA polish, 2026-12-25, migration `0130_customer_notifications.sql`).
A customer has no membership in the businesses they contact; the inquiry makes them a person of each business, and
the router addresses that person. `GET/PUT /api/v1/me/notification-preferences` holds two push switches for every
business at once, `inquiryRepliesPush` (`inquiry.reply`) and `reviewRequestsPush` (`review.request`), both on until
saved (`If-Match`, version "0" never saved); the in-app inbox, the inquiry chat, is always on.
`GET/POST/DELETE /api/v1/me/push-subscriptions` registers the account's own devices (same rules as the per-studio
route, 10 at most). The delivery job applies the account's switch before the per-studio preference for those two kinds,
and sends them to the account's devices as well as to any device the person registered in the business, once per
endpoint. The client's `/me/notifications` shows these switches to a customer without a membership.

### 2.1 WhatsApp channel

docs/30 section 4.4 planned WhatsApp as a later channel; ProMarket needs it at launch because professionals live in
WhatsApp. Implementation: a new channel adapter behind the docs/30 delivery queue, calling the WhatsApp Cloud API with
approved Utility templates (new inquiry, reply, review request). Per Meta's Israel rate card (October 2026) a utility or
authentication template costs about $0.0053, and service replies are free up to 1,000 a month. This is the first
running cost; it starts in phase 1 only with the owner's approval (P-5).

## 3. Phone sign-in (decision D-2: a code by WhatsApp; built in M-6)

Tempo signs in with email and password or passkey through Cognito (docs/36) and decided "no SMS". ProMarket customers
and professionals expect a phone number and a code. The options were:

| Option | How | Cost | Notes |
|---|---|---|---|
| A. Cognito SMS OTP | Cognito `USER_AUTH` with `SMS_OTP`, phone as username | SMS price per message through SNS | Fewest moving parts; uses the existing sign-in screen |
| B. WhatsApp code | A code we make and check, sent as a WhatsApp authentication template | About $0.0053 a code | Cheaper; professionals live in WhatsApp |
| C. Email code first | Keep docs/36 as is, add phone later | $0 after SES domain | Slower start for customers |

**Decided 2026-12-24 by the owner: B**, for customers and professionals. Email and passkey sign-in (docs/36) stay.

### 3.1 Flow

1. The person types a mobile number (`050-2345678`, `0502345678`, `+972 50 234 5678` or `972502345678`). The API
   accepts Israeli mobile numbers only (libphonenumber, region IL, type mobile) and stores them in E.164
   (`+972502345678`).
2. `POST /api/v1/auth/phone/start` makes a six-digit code, stores only its HMAC, sends it, and answers the challenge id,
   the masked number (`050-***-4567`), the channel, the expiry and the resend wait. The answer is the same whether or
   not the phone has an account (no enumeration).
3. `POST /api/v1/auth/phone/verify` checks the code. The first right code for a new phone makes the account (no email,
   phone verified); later right codes reach the same account. The answer is an access token (1 hour) and a refresh
   token (30 days) shaped like Cognito's (`iss`, `sub`, `token_use=access`, `client_id`, `auth_time`, `username`).
4. The app keeps them in `authClient` (`adoptPhone`) and calls `POST /api/v1/session` as after any sign-in. Refresh is
   `POST /api/v1/auth/phone/refresh`.
5. A signed-in account (for example one that signed up by email) adds its phone with `POST /api/v1/me/phone` and
   `POST /api/v1/me/phone/verify`; the phone then signs in to that account (409 `phone.in_use` if another account has
   it).

Every account route (inquiries M-5, reviews M-8, opening a business) takes a phone token the same way as a Cognito
token: the API's `account` scheme forwards a token whose issuer is the phone issuer to the `phone` JWT scheme and any
other to the Cognito `customer` scheme; the account is found by issuer and subject (`identity.external_identities`).
Opening a business needs a verified email **or** a verified phone.

A new phone account has no name. Right after the code is accepted the client asks for the first name (it may be
skipped); an inquiry needs one, so the contact form asks again for an account without a name, and the API answers an
inquiry from an account with neither a name nor an email 400 `inquiry.name_required`, so a business never sees an
anonymous customer (QA polish, 2026-12-25).

### 3.2 Rules

| Rule | Value (configuration `PhoneSignIn:<name>`) |
|---|---|
| Code | 6 digits, cryptographically random |
| Lifetime | 300 s (`CodeLifetimeSeconds`) |
| Wrong tries per code | 5 (`MaxAttempts`); the fifth wrong try ends the code (429 `phone_sign_in.too_many_attempts`) |
| Resend wait | 60 s per phone (`ResendCooldownSeconds`), 429 `phone_sign_in.resend_too_soon` with `Retry-After`; a new code replaces the old one |
| Codes per phone | 5 an hour (`SendsPerPhonePerHour`), 429 `rate_limited` |
| Codes per phone a day | 10 in any 24 hours (`SendsPerPhonePerDay`), across addresses and purposes, 429 `phone_sign_in.daily_limit` with `Retry-After` (SEC-1 F-5, 2026-12-25) |
| Wrong codes per phone a day | 15 wrong tries in any 24 hours over all the phone's codes (`WrongCodesPerPhonePerDay`); past it both new codes and checks (even a right code) answer 429 `phone_sign_in.daily_limit` |
| Codes per address | 20 an hour (`SendsPerIpPerHour`) |
| Code checks per address | 60 an hour (`VerifiesPerIpPerHour`) |
| Refreshes per address | 240 an hour |
| At rest | `identity.phone_sign_in_challenges` keeps HMAC-SHA256(key, challenge id, code), never the code; rows are deleted after a day. The rate counters keep a SHA-256 of the phone or address. |
| Audit | `phone_sign_in.code_sent`, `phone_sign_in.delivery_failed`, `phone_sign_in.locked`, `phone_sign_in.succeeded`, `account.created`, `account.phone_linked`; never the code or the number |

The HMAC key is a SecureString named by `PHONE_SIGN_IN_KEY_PARAMETER` (32+ random bytes, base64, written by a person);
`PHONE_SIGN_IN_KEY` for tests. Without a key or a sender phone sign-in answers 503 `phone_sign_in.unavailable`.

### 3.3 Delivery (`IOneTimeCodeSender`)

| Sender | When | Notes |
|---|---|---|
| `WhatsAppCloudCodeSender` | `PHONE_CODE_SENDER=whatsapp` | `POST https://graph.facebook.com/<version>/<WHATSAPP_PHONE_NUMBER_ID>/messages`, an approved **Authentication** template (`WHATSAPP_AUTH_TEMPLATE`, default `promarket_sign_in_code`, language `he`) with the code in the body and the copy-code button. Token: SSM SecureString named by `WHATSAPP_ACCESS_TOKEN_PARAMETER`. **Off by default.** |
| `LocalCodeSender` | `PROMARKET_LOCAL_PHONE_SIGN_IN=true` (or `PHONE_CODE_SENDER=local`) | Writes the code to the API's log. The API refuses to start with it on Lambda or with `PROMARKET_ENVIRONMENT` other than `local`. |
| `DisabledCodeSender` | otherwise | 503 `phone_sign_in.unavailable` |

**Cost (for decision D-5, owner's approval before any environment turns WhatsApp on):** Meta bills each delivered
authentication template. Per Meta's rate card for Israel (checked October 2026) an authentication message costs about
**$0.0053**; there is no monthly fee and no free tier for authentication templates. Examples: 1,000 sign-ins a month
≈ $5.30; 10,000 ≈ $53. A resent code is billed again; the limits in 3.2 cap one phone at 5 codes an hour. Nothing else
in M-6 bills (no new AWS resource).

### 3.4 Sessions (`IPhoneSessionIssuer`)

| Issuer | When | Notes |
|---|---|---|
| `LocalPhoneSessionIssuer` | `PROMARKET_LOCAL_PHONE_SIGN_IN=true` | The API signs RS256 tokens with issuer `urn:promarket:local-phone-sign-in`, client `promarket-local-phone`. The key is a PEM outside the repository (`PHONE_SIGN_IN_LOCAL_KEY_FILE`, default `<LocalApplicationData>/promarket/local-phone-sign-in-key.pem`, `none` = in memory), so a restart keeps the developer signed in. Development only. |
| `UnavailablePhoneSessionIssuer` | otherwise (every deployed environment today) | Phone sign-in answers 503 before any code is sent. |

### 3.5 Deployed environments (not built yet; needs the owner)

The customer pool signs in by email (`signInAliases: email`, email required), which can't change on an existing pool,
so phone accounts can't live in it. The plan: a second Cognito pool for phone accounts (username = E.164, no self
sign-up, no password, Essentials or Lite: no fixed cost, free up to 10,000 monthly active users) with a custom
authentication challenge: the API, after checking the code itself (3.1, unchanged), calls `AdminInitiateAuth`
`CUSTOM_AUTH` and answers the challenge with a short-lived assertion signed with a key in SSM; a small Lambda trigger
(Define, Create and Verify Auth Challenge) checks the assertion. A `CognitoPhoneSessionIssuer` then replaces the local
issuer, and the `phone` JWT scheme validates that pool's tokens by JWKS. It adds IAM permissions and a pool, so it
waits for the owner's approval together with the WhatsApp cost (D-5) and an environment (E-1).

### 3.6 Developer sign-in, locally

```bash
# API (PostgreSQL migrated; see README)
PROMARKET_LOCAL_PHONE_SIGN_IN=true dotnet run --project backend/ProMarket.Api   # listens on http://localhost:5000
# Apps: VITE_API_URL empty (Vite sends /api to localhost:5000), VITE_PHONE_SIGN_IN=true in apps/*/.env.local
pnpm --filter @promarket/client-web dev    # http://localhost:5174/login
```

Type any Israeli mobile number (for example `050-2345678`), press "שליחת קוד", read the six digits in the API's
terminal (`LOCAL PHONE SIGN-IN CODE for 050-2345678: 123456`) and type them. The console (`admin-web`, port 5173)
signs in the same way.

### 3.7 Who reaches the API: route authorization at the gateway (SEC-2 F-9, 2026-12-25)

API Gateway's JWT authorizer trusts one issuer. Phone sign-in's tokens come from another issuer than the customer
pool (the API's local issuer today, the phone pool of 3.5 once built), and several routes are anonymous by design. The
model in `infrastructure/lib/api/api-stack.ts`:

| Routes | Gateway | Checked by the API |
|---|---|---|
| `GET /api/v1/health`, `GET /api/v1/public/{proxy+}` | none | anonymous |
| `POST /api/v1/public/{proxy+}` (review-link preview, the fake payment page, the public join) | none, throttle `publicThrottle.join` | the link's token; the fake page exists only locally and on dev (SEC-1 F-2); the join needs a signed-in caller |
| `POST /api/v1/auth/phone/{proxy+}` (start, verify, refresh) | none, throttle `publicThrottle.signIn` (1/s, burst 2) | the code, its limits (3.2), the refresh token; 503 where phone sign-in is off |
| `POST /api/v1/webhooks/billing/{provider}` | none, the stage's default throttle | the provider's signature |
| `GET /api/v1/me`, `/api/v1/{proxy+}` (account and tenant routes) | the customer pool's authorizer; **none when `featureFlags.enablePhoneSignIn`** | the `account` scheme: a Cognito or a phone token (3.1), then tenancy and permissions |
| `/api/v1/platform/{proxy+}` | the operator pool's authorizer, always | the `operator` scheme |

The API is the check that counts in every row: its fallback policy needs an authenticated caller on every endpoint not
marked `AllowAnonymous` (`ArchitectureTests` lists those), and each token is validated by its own scheme. So the gateway
only ever refuses earlier; removing its authorizer from the account routes costs only that unsigned calls reach the
function (still capped by the stage's throttle and the function's reserved concurrency). `enablePhoneSignIn` is off in
every environment until phone sign-in is approved and built (3.5, E-1, D-5); turning it on is a config change in the
same PR as the phone pool. With frontend hosting (production) the browser reaches the function through CloudFront's
`/api/*` origin and the Function URL (`AWS_IAM`, origin access control), the execute-api endpoint is off, and only the
API's own checks apply, as before.

## 4. Privacy

The customer's phone is shown to the business only after an inquiry (rule R-6).

**As built (task PRIV-1, migration `0150_privacy_amendment_13.sql`, `Modules/Privacy`;** the full record of processing
is [docs/legal/data-inventory.md](legal/data-inventory.md)):

- **Retention** in the Worker's existing daily `retention.daily` run (`PrivacyRetentionJob`, platform role): 24 months
  after an inquiry's last activity (`greatest(last_message_at, updated_at)`, so an inquiry left open counts too) its
  messages are deleted, its description, neighbourhood and preferred time replaced and `purged_at` set; pictures of
  deleted messages are marked deleted. Unused review links go 30 days after expiry, used ones lose the phone hash, last
  digits and label after 180 days (`redacted_at`), phone sign-in challenges go after a day. In local runs with
  `MEDIA_LOCAL_DIRECTORY`, `LocalMediaOrphanSweep` removes picture files nothing points at.
- **Export:** `GET /api/v1/me/export` (any account) and `GET /organizations/{id}/business/export` (owner,
  `business.export`), both with a sign-in in the last ten minutes, one JSON file each, audited. Chat photos are in
  them as `pictureId` and a signed `pictureUrl` valid six hours (INQ-2).
- **Erasure** (`DELETE /api/v1/me`): in every business the customer wrote to, the customer's messages are erased
  (`erased_at`, words and picture gone; the database lets a message be erased, never edited), the inquiry's free text
  is replaced and an open inquiry closed (`erased_at`), and the person the inquiry made is anonymized. The business's
  own messages stay until the 24 months. Reviews stay as "former customer" (0108 `forget_reviewer`). The account's
  phone sign-in challenges are deleted.
