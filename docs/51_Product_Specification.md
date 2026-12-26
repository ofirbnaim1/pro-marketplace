# ProMarket: Product Specification

> **Status:** Draft for the owner's approval, 2026-12-24
> **Language of the product:** Hebrew, right to left. Code and docs stay in English (docs/AGENTS.md).

## 1. Goal and the first market

Customers in the Sharon area (Raanana, Kfar Saba, Hod Hasharon, Herzliya) find a rated professional in two or three
trades and contact them in under a minute. Professionals in those trades get work and a business page for one small
monthly price, with no commission. Launch trades are chosen in phase 0 (docs/58, task R-1); the working assumption is
air conditioning, plumbing and electrical.

## 2. Journeys

### 2.1 Customer finds and contacts a professional

1. Lands on a trade and city page from Google, a WhatsApp group or a friend's link
   (`/<trade>/<city>`, for example `/mizug-avir/raanana`). The page is readable without JavaScript (docs/54).
2. Sees the professionals who serve that city, ordered by the ranking in docs/54 section 4, each with rating, number
   of reviews, years in business, a "verified" mark and a starting price when the professional gave one.
3. Opens a business page: about, service areas, pictures of work, price list, reviews.
4. Taps "Contact": a short form (what is the problem, how urgent, a picture, the street or neighbourhood).
5. Signs in with a phone number and a one-time code only at this point (docs/56, D-2).
6. The professional gets the inquiry on WhatsApp and in the console; the customer sees it under "My inquiries" and
   can continue in the in-app chat or call.
7. Seven days after the professional marks the job done (or 14 days after the inquiry if no one marked it), the
   customer is asked for a review (docs/55).

### 2.2 Professional joins and goes live

1. Signs up with a phone number, opens a business (organization) with a name, trades and cities.
2. Fills the business page: logo, cover, about text, up to 12 pictures of work, price list lines, opening hours.
3. Verification: business registration number (osek patur or murshe) and, for licensed trades (electricians, gas),
   a licence number; an operator approves (docs/55 section 5).
4. Starts the free first month. The page is listed in the directory as soon as it is approved.
5. Sends a review-request link to up to 20 past customers so the page starts with ratings (docs/55 section 3.2).
6. At the end of the trial: enters a card on the payment provider's page; the subscription becomes `active`.

### 2.3 Operator

Approves businesses, handles reports on reviews, sees the weekly numbers (docs/52 section 8), suspends a business,
grants a free month (lead guarantee, docs/53 section 4).

## 3. Screens

### 3.1 Customer app (`apps/client-web`)

| Screen | Route | Notes |
|---|---|---|
| Home | `/` | Search by trade and city; trades of the launch area as tiles |
| Trade and city list | `/<trade>/<city>` | Server-rendered for SEO, then hydrated |
| Business page | `/p/<slug>` | Public; share link with source (Tempo share links) |
| Contact form | `/p/<slug>/contact` | Sign-in step only on send |
| My inquiries | `/me/inquiries` | Status, chat, call button |
| Inquiry chat | `/me/inquiries/<id>` | Text and pictures |
| Write a review | `/r#<token>` | From the review request; also from My inquiries. The token is in the fragment (M-8) |
| Account | `/me` | Name, phone, notification preferences, delete account (Tempo) |

### 3.2 Professional console (`apps/admin-web`)

| Screen | Notes |
|---|---|
| Today | New inquiries, unanswered for over an hour, reviews waiting for a reply |
| Inquiries | List and chat; mark contacted, quoted, won, lost |
| Business page | Edit and preview at 360 px |
| Reviews | Read, reply once publicly, report |
| Review requests | Send links by WhatsApp or SMS; import a CSV of past customers (Tempo docs/34) |
| Monthly report | Views, inquiries, reply time, rating (adapted from Tempo reports) |
| Subscription | Plan, next charge, invoices, cancel (Tempo billing page) |
| Team | Invite staff, admins and co-owners on any plan, with no limit on the number of users (P-9; Tempo invitations) |

### 3.3 Operator console

Tempo's platform admin, plus: approval queue, review reports, directory overview, billing exceptions.

## 4. Business rules

| # | Rule |
|---|---|
| R-1 | A business appears in the directory only when it is approved, its subscription is `trialing` or `active`, and its page has a name, a trade, a city and at least one picture. |
| R-2 | A business in `past_due` stays listed for 7 days, then is hidden (Tempo restricted mode). |
| R-3 | Only a customer with a verified phone can send an inquiry or a review. |
| R-4 | A review is accepted only from a customer who sent an inquiry to that business or received a review-request link from it; one review per customer per business per 90 days. |
| R-5 | A business cannot edit or delete a review; it may reply once and may report it. |
| R-6 | The customer's phone is shown to the business only after the customer sends an inquiry to it. |
| R-7 | Professionals who do not answer three inquiries in a row within 24 hours are paused in the directory until they reopen (fairness rule). As built (INQ-2, docs/56 section 1.3): the daily run pauses; answering any inquiry or "back to search" in the console reopens; inquiries the customer withdrew or erased don't count. |
| R-8 | Prices are in ILS including VAT. |

## 5. Plans and prices (to validate in phase 0)

| Plan | Price a month | Includes |
|---|---|---|
| Trial | ILS 0 for the first month | Everything in Pro |
| Founders | ILS 49, locked for life | Pro, for the first 50 businesses in an area |
| Pro | ILS 69 | Business page, directory listing, inquiries, reviews, review requests, monthly report |

Every plan lets a business add as many users (owners, admins, staff) as it wants; there is no Team plan (decision
P-9, 2026-12-25).

Lead guarantee: a month with no relevant inquiry gives the next month free (docs/53 section 4).

## 6. Out of scope for launch

Online payment from customer to professional, booking calendars, quotes and invoices inside the app, App Store
apps (Google Play and the install page are in scope, D-6 and docs/61), paid leads (phase 3 option, P-3), more areas (phase 4).
