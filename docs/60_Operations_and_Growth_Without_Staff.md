# Operations and Growth Without Staff

> Owner's question, 2026-12-25: "I don't want to employ people for operations and marketing. How is it done?"
> This document is the answer and the owner's checklist. Docs 51 to 59 describe the product; this one describes how
> the business runs with one person.

## 1. The principle

The product does the routine work. A human handles exceptions, and every exception arrives in one place: the
operator queue (section 3). The target is **2 to 3 hours a week** of operator work at 100 paying businesses.

Three rules follow from it:

1. **Self-service first.** Anything a professional or a customer needs (sign up, publish, pay, change a card, cancel,
   get an invoice, export their data) works without writing to us.
2. **The system decides, the owner reviews exceptions.** Automatic checks accept the clear cases and refuse the
   clearly wrong ones. Only the unclear cases reach the queue.
3. **No commission means no part in the job.** ProMarket does not take a cut, so it does not mediate between a
   customer and a professional. The terms of use say so (docs/legal), and support does not open disputes.

The one thing that is deliberately **not** automated is recruiting the first 20 to 50 professionals in each area
(section 4.2). No automation helps a directory with nobody in it.

## 2. Operations, area by area

Status: **Built** is in the code. **New** was built for this plan on 2026-12-25 on branch `feat/self-serve-ops`
(section 8). **Decision** waits for the owner. **Later** is not built yet.

| Area                                   | How it runs without a person                                                                                                                                       | What reaches the owner                                                              | Status                                                                        |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Professional sign-up                   | Phone sign-up, onboarding `/o/<slug>/start` (details, trades and cities, prices, pictures, verification, publish)                                                  | Nothing                                                                             | Built (M-2, M-6)                                                              |
| Listing in the directory               | Rule R-1 checks it on every read: approved, live subscription, name, trade, city, picture                                                                          | Nothing                                                                             | Built (M-2, M-3)                                                              |
| Stuck sign-ups                         | Reminder 3 days after sign-up listing what is missing                                                                                                              | Businesses still not listed after 7 days appear in the queue                        | New (GROW-2, OPS-2)                                                           |
| Charging                               | Monthly charge through the payment provider; trial ends by itself, retries, grace, restriction and cancel in `billing.daily`                                       | Disputed charges only                                                               | Built with the fake provider (M-9); the real provider needs **D-4**           |
| Trial ending                           | Reminders 7 and 2 days before the trial ends, with a link to billing                                                                                               | Nothing                                                                             | New (GROW-2)                                                                  |
| Invoices and receipts                  | Issued by the payment provider (Grow and PayPlus both offer this; confirm when signing D-4)                                                                        | Nothing                                                                             | **Decision** (D-4)                                                            |
| Verification                           | Check digit of the business or ID number refuses typos before a human sees them                                                                                    | Valid numbers wait for approval in the queue                                        | New (OPS-2)                                                                   |
| Verification against public registries | Automatic lookup in government open data (for example the contractors' registry on data.gov.il)                                                                    | Only numbers the lookup can't confirm                                               | Later                                                                         |
| Reviews                                | Only a customer who contacted the business through the site can review; a text filter holds profanity, phone numbers, links and email addresses                    | Held and reported reviews in the queue                                              | Built (M-8); the filter is New (OPS-2)                                        |
| Unanswered inquiries                   | Reminder to the business after 24 hours without a reply                                                                                                            | Nothing                                                                             | New (GROW-2)                                                                  |
| Failed payment                         | Notice to the owners with a link to update the card, once per failed period                                                                                        | Nothing                                                                             | New (GROW-2)                                                                  |
| Where the business reads all this      | "עדכונים" screen in the console with an unread count in the menu and a bell on a phone; every notice links to its screen. Push as well, where the owner allowed it | Nothing                                                                             | New                                                                           |
| Support                                | Help screen and FAQ in the console (`apps/admin-web/src/features/help/faq.md`), ideas box (`/me/ideas`, `/o/<slug>/ideas`)                                         | New ideas in the queue; email questions with a stated reply time of 2 business days | Built                                                                         |
| AI support bot                         | A bot that answers from the FAQ and the docs, and hands over when it can't                                                                                         | Handed-over questions                                                               | Later, and it costs money (section 6)                                         |
| Privacy requests                       | Export and delete are self-service (`/me/export`, `DELETE /me`, business export)                                                                                   | Nothing                                                                             | Built (PRIV-1); export buttons in the UI are still open                       |
| Abuse and outages                      | Turnstile, send caps, route throttles, alerts at 70% of the free limits                                                                                            | Alerts by email                                                                     | In progress on `feat/ops-1-abuse-and-availability`; the alert email needs E-1 |
| Payment webhooks                       | Signed webhook inbox with retries                                                                                                                                  | Failed webhooks in the queue                                                        | Built (M-9); queue row is New (OPS-2)                                         |

## 3. The operator queue

One screen, "ממתין לטיפול", is the first tab of the operator area in admin-web. It shows a count and the oldest
item's age for each of these:

- verifications waiting for approval;
- held and reported reviews;
- new feature ideas;
- subscriptions in `past_due` or `restricted`;
- failed payment webhooks;
- businesses signed up 7 or more days ago and still not listed.

Each row opens the existing screen. An empty queue says "הכל טופל". **The owner's routine is to open this screen
once a day, or every other day, and clear it.**

## 4. Growth

### 4.1 Customers come from Google

This needs no person once it is live:

- **A page for every trade and city** (`/<trade>/<city>`, for example "electrician in Raanana") and for every
  business (`/p/<slug>`), rendered with full SEO by the Cloudflare worker, with a sitemap and star ratings marked for
  search engines (docs/54 section 5). Built (M-4).
- **Every review adds fresh text** to the business's page, so the pages keep changing without anyone writing them.
- **The owner's one-time steps:** register the domain in Google Search Console and submit the sitemap after E-1;
  open a Google Business Profile for ProMarket itself.

### 4.2 Professionals: the owner sells the first ones, then they bring each other

1. **Founders, by hand (phase 0 and 1 of docs/58).** The owner calls and messages professionals in the launch area
   with the founders offer (₪49 a month locked, 50 per area). This is the only sales work that can't be automated,
   and it is what makes the directory worth searching. The current `docs/pilot` kit is Tempo's and must not be used;
   a ProMarket kit (call script, one-pager, offer, first-hour guide) is an owner task (section 5).
2. **Every professional markets their own page.** The share kit `/o/<slug>/share` has the page link, WhatsApp
   sharing, a QR code to print (a van, a business card, an invoice) and a "rated on ProMarket" badge. Review
   requests after a won job bring the customer to the site. New (OPS-2); review requests are Built (M-8).
3. **Professionals invite professionals.** Each business has a referral link `/o/<slug>/referrals`. When an invited
   business pays its first month, the inviter gets a free month (at most 12 a year). New (GROW-2).
4. **Paid ads only after revenue.** After the gate of 20 paying businesses (P-5), a small Google Ads campaign per
   trade and city, aimed at the same pages. Not before.

### 4.3 Keeping them: the monthly report

A professional stays when they see that the subscription brings work. On the 1st of each month every business gets a
notice "your monthly report is ready", and the console screen `/o/<slug>/report` shows page views, contact starts,
inquiries, won jobs, reply time and rating, each against the previous month, with one line of advice when something
is weak. Page views are counted without personal data. New (GROW-1).

## 5. What the owner does

### Once, before launch

| #   | Task                                                                                    | Why                                                    | Reference        |
| --- | --------------------------------------------------------------------------------------- | ------------------------------------------------------ | ---------------- |
| 1   | Decide D-1 (name and domain), D-4 (Grow or PayPlus), D-5 (WhatsApp cost)                | They block the environment, charging and phone sign-in | docs/58          |
| 2   | Open the accounts of E-1 (AWS, Neon, Cloudflare) and write the secrets                  | Nothing is live without them                           | docs/59          |
| 3   | Open the business (sole proprietor or company) and appoint an accountant                | Charging needs an invoicing business                   |                  |
| 4   | Have a lawyer review the terms of use and privacy policy                                | Reviews of businesses and amendment 13                 | docs/legal       |
| 5   | Fill the accessibility coordinator details                                              | The statement holds placeholders                       | `/accessibility` |
| 6   | Write the ProMarket pilot kit: call script, one-pager, founders offer, first-hour guide | Replaces the Tempo kit in docs/pilot                   | docs/58 phase 0  |
| 7   | Google Search Console with the sitemap, and a Google Business Profile                   | Customers from search                                  | section 4.1      |
| 8   | A support email address and its reply-time promise on the help screen                   | One channel for exceptions                             |                  |

### Launch (weeks 1 to 8, docs/58 phases 0 and 1)

- 20 interviews with professionals in the launch area, then personal recruiting of the founders.
- Help the first professionals fill their page in a 10-minute call, and ask each one to send review requests to
  recent customers. That is the fastest way to a directory with ratings.

### Every week (about 2 to 3 hours)

- Clear the operator queue (section 3).
- Answer support email that the help screen did not answer; when a question repeats, add it to the FAQ.
- Glance at the weekly numbers (docs/52 section 8) and at the alert inbox.

### Every month

- Read the ideas box and answer the ideas.
- Check what the monthly reports say across businesses: who has few views or slow replies, and whether a trade or
  city needs more professionals.
- Review costs against section 6.

## 6. Costs

The platform stays at $0 a month until revenue (ADR-0021, P-5). The rows that cost money, from docs/59 section 7, plus
the ones this plan adds:

| Item                                                        | Cost                                                                                | Approval          |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------- | ----------------- |
| Payment provider (D-4)                                      | Per-charge fee per the contract, possibly a monthly fee                             | Owner             |
| WhatsApp Cloud API (D-5): codes, review requests, reminders | About $0.03 to $0.05 per authentication message to Israel; verify Meta's price list | Owner             |
| Domain (D-1)                                                | About $1 to $2 a month                                                              | Owner             |
| Email sending (SES), if reminders also go by email          | $0.10 per 1,000 emails                                                              | Owner             |
| AI support bot (later)                                      | Per use of a language model; at a few hundred questions a month, a few dollars      | Owner, when built |
| Accountant and lawyer                                       | Per service, not a salary                                                           | Owner             |
| Ads (after 20 paying)                                       | A budget the owner sets                                                             | Owner             |

Everything built on the branches in section 8 runs at $0: in-app notices and push, the existing daily jobs, the
existing database.

## 7. What is deliberately left to people

- The first professionals in every new area: a phone call sells better than any screen.
- Disputes about a charge: the payment provider handles the refund; the owner decides.
- Law, tax and accounting: outside professionals paid per service.
- One-off creative work (a logo revision, photos, a video): freelancers per project, not staff.

## 8. Built for this plan on 2026-12-25

All on branch `feat/self-serve-ops` (from `feat/feature-ideas`), merged from the three task branches below.

| Task    | What                                                                                                                                                                                                                                                                                                 | Migration |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| GROW-1  | `marketplace.business_stats_daily` counters (views and contact starts, no personal data) fed by `POST /api/v1/public/businesses/{slug}/view`; `GET /organizations/{id}/business/report?month=`; console `/o/<slug>/report`; `report.monthly` notice on days 1 to 3 of a month from `retention.daily` | 0170      |
| GROW-2  | Referral codes, referrals and credits (`referral`, `referral_welcome`), cap 12 a year; `?ref=` kept through sign-up; console `/o/<slug>/referrals`; `LifecycleNudgeJob` after `billing.daily` with `notifications.nudge_log` so each nudge goes once                                                 | 0180      |
| OPS-2   | Console `/o/<slug>/share` (link, WhatsApp, QR PNG, badge); `GET /api/v1/platform/queue` and `/operator/queue` as the operator's landing tab; ID check digit on verification; `ReviewTextScreen` holds reviews with links, phone numbers, emails or profanity                                         | none      |
| Notices | Console `/o/<slug>/notices` ("עדכונים") over the existing `/me/notifications`, unread count in the menu, bell on a phone                                                                                                                                                                             | none      |

### Owner decisions this plan needs

- **Referral reward:** a free month for the inviter and for the invited business, at most 12 a year per inviter. This
  is a proposal in the code (docs/53 section 8), not yet an owner decision.

### Open after this plan

- The review writer is not told that the text filter held their review; the blocklist is short and whole-word.
- The operator queue has no notification of its own: the owner opens it.
- `notifications.nudge_log` has no retention rule yet (one small row per business, kind and period).
- The operator's "run the daily job" button runs billing only, not the nudges.
- Page views from the business's own staff are skipped only when the app already knows who is signed in.
- The new screens were tested at 360 and 1280 px in unit tests, not yet walked in a browser.

## 9. Later

- AI support bot over the FAQ and docs (costs money, section 6).
- Registry lookups for verification from government open data.
- Quotes from professionals to customers and job reminders (docs/58 phase 3).
- Paid extra leads (P-3, phase 3).
