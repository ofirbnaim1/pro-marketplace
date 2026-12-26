# Inquiries, Messaging and Phone Sign-In LLD

> **Status:** Draft, 2026-12-24; section 3 decided (D-2) and built (M-6) on 2026-12-24; section 2.1 built (M-7) on
> 2026-12-25, off until the cost decision D-5. Builds on docs/30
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
  customer's person for the first answer they have not read. WhatsApp is routed by M-7 (section 2.1, off until D-5); email (D-1) is not routed yet.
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

### 2.1 WhatsApp channel (task M-7, built 2026-12-25; real sending waits for the cost approval D-5)

docs/30 section 4.4 planned WhatsApp as a later channel; ProMarket needs it at launch because professionals live in
WhatsApp. It is built behind the docs/30 delivery queue and **off by default** in every environment: nothing is sent
until the owner approves the cost below (D-5) and a person writes the WhatsApp secrets in SSM.

**What goes by WhatsApp.** Three marketplace kinds, each as an approved Meta **utility** template in Hebrew with
variables and a URL button: `inquiry.new` (to each owner, admin and staff member of the business),
`inquiry.reply` and `review.request` (to the customer). Every other kind stays in the app and on push. The in-app
notice (the inbox item, the inquiry chat) is always written as before; WhatsApp only replaces push for that notice.

**Opt-in (consent).** WhatsApp requires the person's opt-in before a business sends templates. One switch per
account, for every business, kept in `notifications.whatsapp_consents` (migration `0163_whatsapp_channel.sql`) with
the number that consented, the time, the source and the wording version; every grant and withdrawal is also appended
to `notifications.whatsapp_consent_events` as the proof. Sources:

| Source | Where | Who |
|---|---|---|
| `contact_form` | The contact form's box "שלחו לי עדכונים על הפנייה בוואטסאפ", never ticked in advance (`whatsAppOptIn` on `POST /api/v1/me/inquiries`) | A customer with a verified phone who has not opted in |
| `customer_settings` | `/me/notifications` in the app, switch "עדכונים בוואטסאפ" | Customers |
| `console_settings` | Console settings, section "התראות", card "וואטסאפ", switch "הודעה בוואטסאפ על כל פנייה חדשה" | Each professional for themselves |
| `whatsapp_reply` | A whole answer "STOP" / "הסר" / "עצור" to any of our messages (the webhook) | Anyone; withdrawal only |

`GET/PUT /api/v1/me/whatsapp-consent` (`{ granted, source }`) serves both apps; the answer says whether the
environment sends WhatsApp at all (`available`), and the apps show nothing when it does not. Opting in needs a phone
verified by a code (400 `whatsapp.phone_required`); a consent counts only for the number the account has verified
now, so changing the phone voids it until the person opts in again. Account deletion deletes both tables' rows; the
customer export (`GET /me/export`) includes the consent events.

**Delivery** (`WhatsAppDelivery`, run by the worker's `notifications.deliver` before push):

1. Route: each request of the three kinds gets one `whatsapp` line: `skipped` `undeliverable` without a verified
   phone, `skipped` `no_consent` without the opt-in for that number, else `queued`; inside quiet hours (the person's,
   else the business's, else 22:00 to 08:00) it waits until they end.
2. Send: due lines are claimed (`FOR UPDATE SKIP LOCKED`), consent and limits are checked again, the message is
   recorded in `notifications.whatsapp_messages` (delivery id, account, template, Meta's `wamid`, status; never the
   number or the words) and handed to the sender. A busy Meta (429, 5xx, Meta's throughput codes, unreachable) is
   retried after 1 minute, 10 minutes and 1 hour; anything else is `dead`.
3. **At most once:** a line a dead worker left in `sending` is closed as `dead` `unknown_outcome` after ten minutes,
   never sent again; a timeout is final too. A second copy would be billed and read twice; the person still has the
   in-app notice and push.
4. **Fallback to push:** the push line of the same request waits while the WhatsApp line is queued or sending; once
   WhatsApp accepted it, push is `skipped` `other_channel`; when WhatsApp is skipped, dead, or later reported
   `failed` by the webhook, push is routed as before (the webhook frees the skipped push line and wakes the worker).
   With the channel off, push behaves exactly as before M-7.
5. **Limits** (`WhatsApp:<name>`, a line over a cap is `skipped` `rate_limited` and push goes instead): 5 an hour and 20
   a day per recipient (`PerRecipientPerHour`, `PerRecipientPerDay`), 300 a day for the whole platform
   (`PlatformPerDay`, a hard ceiling on the bill: about $1.60 a day). `WhatsApp:SendsDisabled=true` is the manual kill
   switch, as OPS-1's `PhoneSignIn:SendsDisabled` for sign-in codes: no WhatsApp line is made and push goes as before.
   These caps count from `whatsapp_messages` (exact per recipient); they are separate from OPS-1's daily send budget
   for sign-in codes, which bounds anonymous sends.
6. Audit: `notification.sent` / `notification.failed` with kind, channel, template, ids and Meta's error code; never
   the number or the words.

**Senders** (`IWhatsAppSender`, chosen by `WHATSAPP_NOTIFICATIONS` in the worker; the API reads it only to offer the
opt-in):

| Sender | When | Notes |
|---|---|---|
| `WhatsAppCloudSender` | `WHATSAPP_NOTIFICATIONS=cloud` and M-6's `WHATSAPP_PHONE_NUMBER_ID` and `WHATSAPP_ACCESS_TOKEN_PARAMETER` | `POST https://graph.facebook.com/<WHATSAPP_GRAPH_VERSION>/<phone number id>/messages`, `type: template`, language `he`, body parameters and the URL button's suffix. Token: the same SSM SecureString as M-6's code sender. **Billable; owner's approval (D-5).** |
| `LocalWhatsAppSender` | `WHATSAPP_NOTIFICATIONS=local` | Writes the message to the worker's log with the number masked (`050-***-4567`). Refused on Lambda or with `PROMARKET_ENVIRONMENT` other than `local`, by the API and the worker, like `LocalCodeSender`. |
| none | otherwise (every environment today) | No WhatsApp line is made; notices go to the app and push. |

**Webhook** `GET/POST /api/v1/webhooks/whatsapp` (anonymous at the gateway, its own route keys like the billing
webhooks of SEC-3; listed in `ArchitectureTests`):

- `GET` (registration once, at Meta): answers `hub.challenge` as text when `hub.mode=subscribe` and
  `hub.verify_token` matches the SecureString named by `WHATSAPP_WEBHOOK_VERIFY_TOKEN_PARAMETER`
  (`/promarket/<env>/whatsapp/webhook-verify-token`); 403 otherwise.
- `POST`: `X-Hub-Signature-256` must be `sha256=` + the HMAC-SHA256 of the raw body under the app secret
  (`WHATSAPP_APP_SECRET_PARAMETER`, `/promarket/<env>/whatsapp/app-secret`), compared in constant time; else 401
  `whatsapp.signature_invalid`. Bodies over 256 KB are refused. Statuses only move forward (`sent` → `delivered` →
  `read`; `failed` only before delivery), so a repeated or late event changes nothing; `delivered`/`read` mark the
  line `delivered`; `failed` marks it `failed` (`wa_<Meta code>`) and hands the notice to push. A STOP answer
  withdraws the consent of the account with that number. The body is never stored or logged.
- Without the secrets (every environment today) both answer 404 `whatsapp.webhook_disabled`. Local runs and tests
  may set `WHATSAPP_APP_SECRET` and `WHATSAPP_WEBHOOK_VERIFY_TOKEN` inline.

**Templates to submit to Meta** (category Utility, language Hebrew `he`, all with the footer
"להפסקת ההודעות בוואטסאפ השיבו הסר"). The words are in `WhatsAppTemplates` (code) and must match what Meta approves;
a change means a new template name. `<console-host>` and `<app-host>` are the production hosts (D-1).

| Name | For | Body | Variables | Button (URL, dynamic suffix) |
|---|---|---|---|---|
| `promarket_inquiry_new` | Business | פנייה חדשה ל{{1}}: {{2}} ב{{3}}. הפרטים והצ׳אט עם הלקוח מחכים בתיבת הפניות. | 1 business name, 2 trade, 3 city | "לפנייה" → `https://<console-host>/o/{{1}}` (`<slug>/inquiries/<id>`) |
| `promarket_inquiry_reply` | Customer | התקבלה תשובה מ{{1}} לפנייה שלך. התשובה מחכה בצ׳אט של הפנייה. | 1 business name | "לתשובה" → `https://<app-host>/me/inquiries/{{1}}` (inquiry id) |
| `promarket_review_request` | Customer | איך הייתה העבודה עם {{1}}? נשמח לדירוג שלך. הדירוג עוזר ללקוחות אחרים לבחור בעל מקצוע. | 1 business name | "לדירוג" → `https://<app-host>/me/inquiries/{{1}}` (inquiry id) |

No message carries the customer's name, phone or words: the business reads them in the console. Meta may classify a
review request as Marketing instead of Utility (it decides the category on review); if it does, it costs the
marketing rate below, or the kind can stay on push only.

**Cost (decision D-5; checked 2026-12-25).** Meta charges per delivered template message since 2025-07-01, by the
recipient's country and the template's category; utility messages sent inside an open customer-service window are no
longer free from 2026-10-01; the free tier (1,000 a month per number) covers service messages only, not
templates ([Meta, Pricing on the WhatsApp Business Platform](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)).
Meta's own page links its rate card files rather than listing countries; the rate for Israel (`IL`, +972) in the
2026-10-01 rate card, as reproduced by a third party, is **$0.0053 per delivered utility (and authentication)
message**, $0.0353 per marketing message, with volume discounts of up to 25% on utility
([Invent, WhatsApp pricing for Israel](https://www.useinvent.com/whatsapp-pricing/israel)); an Israeli developer's
reading of the same card gives $0.0053 too
([Times of Israel blog, Oct 2026](https://blogs.timesofisrael.com/your-whatsapp-bots-october-bill-is-₪0-almost/)).
Confirm the figure in Meta's rate card in WhatsApp Manager before approving.

| Volume | Utility at $0.0053 | Notes |
|---|---|---|
| 1,000 notices a month | ≈ $5.30 | e.g. 30 businesses, a few inquiries a day each |
| 5,000 a month | ≈ $26.50 | |
| 9,000 a month (the 300 a day ceiling) | ≈ $47.70 | the hard cap above; raise it only with the owner |

There is no monthly fee; Meta bills only delivered messages (a failed one is free). The phone number and the Meta
business account themselves cost nothing. No AWS resource is added (the worker and the API already exist).

**To turn it on (owner, after approving D-5):** a Meta business account and number (M-6's), the three templates
approved, a person writes `/promarket/<env>/whatsapp/app-secret` and `/promarket/<env>/whatsapp/webhook-verify-token`
(and M-6's token), then one PR sets `WHATSAPP_NOTIFICATIONS=cloud` on the worker, the parameter names on the API and
worker, and their IAM read permission; the webhook URL `https://<api-host>/api/v1/webhooks/whatsapp` is registered at
Meta with the verify token.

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
An inquiry falls back to the email's local part because only the business sees it. A review is public ("first name and
initial", docs/55), so it never falls back: the API answers 400 `review.name_required` and the review screen asks for the
name inline, saves it with `PATCH /me` and then posts the review (2026-12-25).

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
| Codes per phone per day | 10 (`SendsPerPhonePerDay`), 429 `rate_limited` until 00:00 UTC (OPS-1) |
| Codes per address per day | 40 (`SendsPerIpPerDay`) |
| Daily send budget (kill switch) | 500 codes a day for everyone (`DailySendBudget`); past it 503 `phone_sign_in.budget_exhausted` until 00:00 UTC. `PhoneSignIn:SendsDisabled=true` stops all sends by hand. See docs/runbooks/abuse-protection.md |
| Bot check | Cloudflare Turnstile token in `X-Turnstile-Token` on the code request (400 `captcha.required`, `captcha.failed`; 503 `captcha.unavailable`), OPS-1 |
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

**Business phone and contact taps (task CONTACT-1).** R-6 above covers the customer's phone. The business's own
contact phone is published only when its owner turns the switch on (docs/52 section 7.1), and a tap on "התקשרו" or
WhatsApp stores no address and no account: only the business, the kind and the time, kept 400 days. Saved businesses
(favorites) belong to the customer's account, are in the export and go with the account.
