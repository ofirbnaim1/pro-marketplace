# Records of processing (data inventory)

> **Status:** Draft, 2026-12-25 (task PRIV-1). Written against the Privacy Protection Law, 5741-1981, as amended by
> amendment 13 (in force since August 2025), and the Data Security Regulations, 5777-2017. **For lawyer review**, as
> are the other files in this folder: it records what the code does, not a legal opinion. The Hebrew privacy policy
> ([privacy-policy.he.md](privacy-policy.he.md)) must say the same things; change both in the same PR.

The controller is the operator of ProMarket (placeholder in the privacy policy, section 1). Professionals are
controllers of what they do with a customer's details outside the platform; inside the platform the operator
processes everything listed here.

## 1. Who the data is about

| Data subject | How they meet the platform |
|---|---|
| Customer | Signs in (phone code or email), searches, sends inquiries, chats, writes reviews |
| Professional (owner, admin, staff of a business) | Opens a business, edits its page, answers inquiries and reviews, pays the subscription |
| Past customer named by a business | A business sends a review link to a phone number (`POST /business/review-requests`) |
| Operator staff | Approve businesses, moderate reviews, support |
| Any visitor | Technical data (address, device) for security and rate limits |

## 2. What is kept, why, where, who sees it, how long

Storage: PostgreSQL (Neon, table names below), pictures in a private S3 bucket (local runs: `MEDIA_LOCAL_DIRECTORY`),
logs in CloudWatch. Every table of a business carries `organization_id` and row-level security (docs/04, docs/52).

| Data | Table(s) | Purpose (legal basis) | Who sees it | Retention | On erasure |
|---|---|---|---|---|---|
| Account: name, email, phone, verified flags, locale | `identity.user_accounts`, `identity.external_identities` | Sign-in, contact by the chosen business (contract) | The account; a business only after an inquiry (R-6) | Until the account is deleted | Row deleted |
| Phone sign-in codes | `identity.phone_sign_in_challenges` (HMAC of the code, phone, times) | Sign-in security (contract, security) | Nobody (API only) | **1 day** (daily run) | Deleted with the account |
| Rate counters | `identity.rate_counters` (SHA-256 of phone or address) | Abuse prevention (legitimate interest) | Nobody | 1 day after the window | Not linked to the account |
| Notification switches and devices | `notifications.account_preferences`, `notifications.account_push_subscriptions` | Service messages the customer chose (consent for push) | The account | Until changed or the account is deleted | Deleted (FK cascade) |
| WhatsApp opt-in and its history: the consenting number, state, source, wording version, times | `notifications.whatsapp_consents`, `notifications.whatsapp_consent_events` | Proof of the person's opt-in that WhatsApp requires (consent) | The account (and its export) | Until the account is deleted; withdrawals are kept as events | Deleted (FK cascade) |
| WhatsApp message records: template, Meta's message id, status (never the number or the words) | `notifications.whatsapp_messages` | Delivery status, the sending caps, Meta's billing questions | Nobody (worker and webhook only) | **90 days** (delivery run) | Account link cleared |
| Inquiry: trade, city, urgency, status, dates | `marketplace.inquiries` | Connect customer and business (contract) | The customer, the business's owner, admins and staff | Row kept while the business exists | Link to the account removed; status closed |
| Inquiry free text: description, neighbourhood, preferred time | `marketplace.inquiries` | Same | Same | **24 months after the last activity** (daily run replaces it) | Replaced at once |
| Chat messages and pictures | `marketplace.inquiry_messages`, `media.media_objects` | Same | Same | **24 months after the inquiry's last activity**, then deleted | The customer's messages lose words and pictures at once; the business's own messages stay until the 24 months (the business's record, disputes) |
| The customer as a person of the business (name, email, phone) | `people.people` (source `inquiry`), `people.contact_points` | Rule R-6: the business may answer and serve | The business | While the business exists, unless erased | Anonymized (name "נמחק", no contact points, notes, tags or notification rows) |
| Customer records the business added itself (import, staff) | `people.*` | The business's own customer list | The business | Archived people seven years (docs/27 P-2) | Detached from the login only; the business is their controller and erases them on request (docs/27 section 4.7) |
| Reviews: scores, text, shown name, reply | `marketplace.reviews` | Trust in the directory (legitimate interest, terms of use) | **Public** (published ones), the business, operators | While the business is listed, unless removed by moderation | Shown name cleared ("former customer"); scores and text stay |
| Review reports | `marketplace.review_reports` | Moderation (legitimate interest, defamation exposure) | Operators, the business | While the review exists | Reporter link cleared; the report stays for the moderation record |
| Review links (business-sent): HMAC of the phone keyed by a server pepper and the business (SEC-1 F-7), last 4 digits, the business's label | `marketplace.review_requests` | One review per customer per 90 days (R-4), the business's list of sent links | The business (label, last 4), nobody sees the hash | Unused: **30 days after expiry** (deleted). Used: hash, digits and label cleared **180 days after use** | Account link cleared; the hash goes by retention |
| Review links (after an inquiry) | `marketplace.review_requests` | Ask for a review 7 or 14 days after an inquiry | The customer | As above | Account link cleared, the link can no longer be used |
| Business page: name, about, trades, cities, price lines, pictures | `organizations.organizations`, `marketplace.businesses`, `business_*`, `price_lines`, `media.*` | The directory (contract) | **Public** once listed | While the business exists | Organization removal (operator, docs/26) |
| Registration and licence numbers | `marketplace.businesses.*_enc` (AES-GCM, key in SSM) | Verification (legal requirement for licensed trades, legitimate interest) | Operators decrypt in the queue | While the business exists | With the business |
| Complaints about a job: category, the customer's words, the business's one answer, outcome and the operator's note (TRUST-1) | `marketplace.complaints` | Resolve disputes about jobs found through the platform; keep the platform trustworthy (legitimate interest, terms of use section 5) | The customer, the business's owner and admins, operators | **24 months after closing**, then the words and the answer are cleared (category, outcome and note stay) | Words and photos cleared at once; the report stays |
| Complaint photos | `marketplace.complaint_photos`, `media.media_objects` | Evidence the customer chose to attach | Same | Released with the words (24 months after closing) | Released at once |
| Licences of licensed trades: type, number (encrypted), holder's name, expiry date, optional photo, decision (TRUST-1) | `marketplace.business_licences`, `media.media_objects` (`licence_photo`) | The "מורשה" badge and rule R-1 for trades the law licenses (legal requirement, legitimate interest) | The owner (number masked); operators decrypt in the queue; the badge shows only the licence type and is **public** | While the business exists; photos of replaced licences released by the daily run | With the business |
| Team: memberships, roles | `organizations.memberships`, `authz.*` | Access control | The business's owner and admins | Removed memberships kept with the business | Membership ended and detached |
| Subscription and billing | `billing.*` | Charging the subscription, tax records (legal obligation) | The owner, operators | Seven years (placeholder, accountant to confirm) | Kept as the law requires |
| Notification requests, deliveries, inbox items | `notifications.requests`, `deliveries`, `inbox_items` | Delivering service messages | The recipient | Requests and deliveries 90 days, inbox items 180 days (`RetentionJob`) | Deleted for an anonymized person |
| Consent records | `people.consents` | Proof of consent (legal obligation) | The business, the person | Kept as proof (states, times, text versions; no names) | Kept |
| Audit log | `audit.audit_events` (ids, actions, counts; never words, names, emails or codes) | Accountability, security (legal obligation, regulation 10) | Owner and admins (their business), operators | Placeholder in the privacy policy, section 7 | Kept; holds no personal content |
| Logs | CloudWatch | Operations, security | Operators | Placeholder (about 30 days) | Not linked |

## 3. Retention jobs

All run in the Worker's existing daily `retention.daily` message (EventBridge Scheduler, one message a night; no new
schedule and no new cost). Counts only are logged.

| Job | Code | Rule |
|---|---|---|
| Invitations, inbox items, announcements, notification requests and deliveries | `RetentionJob` (inherited) | 90 / 180 / 180 / 90 days |
| Inquiry chat | `PrivacyRetentionJob` | When `greatest(last_message_at, updated_at)` is 24 months old: messages deleted, description, neighbourhood and preferred time replaced, `purged_at` set, pictures marked deleted. An inquiry left open with no activity counts the same |
| Unused review links | `PrivacyRetentionJob` | Deleted 30 days after `expires_at` (past the daily run's 30-day catch-up window, so a link is never issued again) |
| Used review links | `PrivacyRetentionJob` | Phone hash, last four digits and label cleared 180 days after `used_at` (twice the R-4 window); `redacted_at` set |
| Phone sign-in challenges | `PrivacyRetentionJob` | Deleted a day after `created_at` |
| Local picture files (development only) | `LocalMediaOrphanSweep`, when the Worker runs with `MEDIA_LOCAL_DIRECTORY` outside Lambda | Unfinished uploads under `incoming/` after a day; files under `media/` whose row is gone, deleted or rejected, after a day. In S3 the bucket's lifecycle rule expires `incoming/` after a day |
| Closed complaints (TRUST-1) | `PrivacyRetentionJob` | 24 months after `closed_at`: description and the business's answer cleared (`erased_at` set), complaint photos released |
| Unattached licence photos (TRUST-1) | `PrivacyRetentionJob` | A `licence_photo` upload that no licence points at is marked deleted a day after the upload |
| Chat photos never sent (INQ-2) | `PrivacyRetentionJob` | A photo uploaded to an inquiry but not sent in a message is marked deleted a day after the upload |

Gap: a chat photo marked deleted by the retention above keeps its S3 object until a sweep with delete permission
exists (the Worker has no bucket access today; docs/security O-4). Erasure deletes the customer's photo objects at
once. Chat photos exist since INQ-2 (docs/56 section 1.2).

## 4. Access and export (right of access, section 13)

| Who | Route | Contents |
|---|---|---|
| Customer (any account) | `GET /api/v1/me/export` | `promarket.customer-export` v1: `account`, `notificationPreferences`, `pushDevices`, `memberships`, `businessRecords`, `inquiries` (with every message of the thread), `phoneSignInCodes` (times only), `reviews`, `reviewReports`, `reviewLinks`, `businesses` (names of those mentioned) |
| Business owner (`business.export`) | `GET /api/v1/organizations/{id}/business/export` | `promarket.business-export` v1: `business` (page, verification state; registration numbers only flagged), `trades`, `cities`, `priceLines`, `pictures`, `team`, `customers` (name, contacts), `inquiries` (with chat), `reviews`, `reviewRequests` (label, last 4), `reviewReports` (filed by the business) |
| A person in one business's records | `POST /organizations/{id}/people/{personId}/export` (staff, `people.export`) | docs/27 section 4.7 |

Both new routes need a sign-in within ten minutes, answer a JSON file (`Content-Disposition: attachment`,
`Cache-Control: no-store`), never include a hash, token or key, and are audited (`account.exported`,
`business.exported`).

## 5. Erasure (right to deletion, section 14)

`DELETE /api/v1/me` (recent sign-in, typed email or phone), in one transaction:

1. Every membership ends; a sole owner must transfer the business first (409 `account.sole_owner`).
2. In every business the account wrote to: its own messages lose words and pictures (`erased_at`; the database lets a
   message be erased, never edited); the inquiry's free text is replaced and an open inquiry closed; the person the
   inquiry made is anonymized. Audit `customer.erased` with counts.
3. Phone sign-in challenges of the account's phone are deleted.
4. The account row goes; foreign keys clear the account from inquiries, messages, reviews (shown name cleared by
   `forget_reviewer`), review links and reports, and delete preferences and devices.
5. Pictures of erased messages, and chat photos the customer uploaded but never sent, are deleted from the store after
   the commit; then the Cognito user.

**Kept on purpose** (what the law or a dispute needs): the business's own messages until the 24-month retention,
review scores and text as "former customer", moderation reports, consent records, the audit log (no personal
content), billing records.

## 6. Open points for the lawyer

- Whether keeping the business's own messages for 24 months after a customer's erasure is proportionate.
- Whether a "former customer" review (text kept) is acceptable after erasure, or the text must go on request.
- Complaints (TRUST-1): whether 24 months after closing is proportionate; whether the customer's words and the business's answer may be shown to the operator and the business as designed; the wording that ProMarket does not mediate and owes no refund.
- Licences (TRUST-1): the holder's name is personal data (it may be a person other than the owner); lawful basis for keeping a copy of a licence photo; whether the badge may state "מורשה" without ProMarket verifying beyond the manual check.
- Retention of audit logs, billing records and technical logs (placeholders in the privacy policy, section 7).
- Database registration and a privacy protection officer after amendment 13 (also in [README.md](README.md)).
