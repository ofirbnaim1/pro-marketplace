# Marketing Plan

> **Status:** 2026-12-25. The owner asked how ProMarket gets marketed: Google, Bing, other sites, what has to be done
> and in what order (app stores are a separate, later topic). This is the answer and the task list. Task numbers are
> MKT-n; the owner's tasks say **Owner**, the ones Claude builds say **Claude**. Section 8 tracks status.
>
> **The ready-to-use Hebrew kit (playbook, call script, one-pager, messages, ads preparation) is in
> [docs/marketing](marketing/README.md)** (MKT-12). It replaces the Tempo studio kit that was in `docs/pilot`.

## 1. The rule that decides the order

ProMarket is a two-sided marketplace. A customer who searches "electrician in Raanana" and finds nobody does not
come back; a professional pays only while customers reach them. So **professionals come first, customers second**,
and every channel below belongs to one of the two steps:

| Step | Who | Main channel | Paid? |
|---|---|---|---|
| 1 | Professionals (they pay) | Direct sales by the owner, then professionals inviting professionals | No |
| 2 | Customers (free) | Google and Bing (local SEO), professionals sharing their own page, local community groups | No |
| 3 | Both, faster | Google Ads, Meta ads | Only after revenue (ADR-0021, gate P-5: 20 paying businesses) |

The launch area stays small on purpose (P-4: Raanana, Kfar Saba, Hod Hasharon, Herzliya, two or three trades):
competing nationally with Midrag or B144 on "electrician" is not winnable; "electrician in Raanana, prices and
verified reviews" is.

## 2. Search engines (Google, Bing, AI search)

### What is already built (M-4, docs/54 section 5)

The client app's Cloudflare worker writes, for every trade page `/<trade>`, trade and city page `/<trade>/<city>`
and business page `/p/<slug>`: title, description, canonical, Open Graph, JSON-LD (breadcrumbs, item list, the
LocalBusiness subtype, AggregateRating only with real reviews), and a pre-rendered body that crawlers read without
JavaScript. It serves `/robots.txt`, `/sitemap.xml` and the two child sitemaps.

### Added by MKT-1 (this plan, Claude)

- **Thin pages stay out of the index.** A trade and city page with fewer than 3 listed businesses
  (`MIN_INDEXABLE_BUSINESSES` in `apps/client-web/public/_worker.js`) is served but marked `noindex, follow` and left
  out of the sitemap. Many near-empty pages teach search engines that the whole site is thin; the page joins the
  index by itself when the third business is listed.
- **"How much does it cost" on every list.** With at least 3 published starting prices, the list says
  "כמה עולה <trade> ב<city>? ... between X and Y, usually around Z" (lowest, highest, median). It is in the
  pre-rendered page and in the app (`priceSummaryLine` in `src/features/directory/directory.ts`). Price questions
  are the local searches a new site can win, and the numbers come from real price lists, not written filler.
- **IndexNow.** The worker serves `/<key>.txt` when client-web is built with `VITE_INDEXNOW_KEY`. The weekly workflow
  `.github/workflows/indexnow.yml` (and a manual run after a big change) submits every sitemap URL to
  `api.indexnow.org`, which passes it to Bing, Yandex, Seznam and Naver. Google does not take IndexNow; it reads the
  sitemap. The workflow does nothing until the repository variables `SITE_ORIGIN` and `INDEXNOW_KEY` exist.
- **`/pros` is in the sitemap** (section 3).

### The owner's one-time steps (free)

| # | Step | Why |
|---|---|---|
| MKT-2 | **Owner:** choose the name and buy the domain (D-1) | Nothing ranks without it; a domain's age counts, so earlier is better |
| MKT-3 | **Owner:** Google Search Console: verify the domain with a DNS TXT record in Cloudflare, submit `https://<domain>/sitemap.xml` | Google learns the site exists; the owner sees which searches show it and which pages are not indexed |
| MKT-4 | **Owner:** Bing Webmaster Tools: "import from Google Search Console" (one click). Then set the repository variables `SITE_ORIGIN` (`https://<domain>`) and `INDEXNOW_KEY` (any 32 letters and digits) in GitHub, and the same key as `VITE_INDEXNOW_KEY` for the client-web build | Bing also serves DuckDuckGo and Yahoo, and ChatGPT's search leans on Bing's index |
| MKT-5 | **Owner:** a Google Business Profile for ProMarket itself | Brand searches and Maps show ProMarket |
| MKT-6 | **Owner:** ask every professional to link to their `/p/<slug>` page from their own Google Business Profile, Facebook page and WhatsApp Business profile | Every link from a real business strengthens the whole domain |

### Expectations

A new domain usually needs **3 to 6 months** before search brings steady traffic. Search is the long channel; step 1
(professionals) and the sharing channel of section 4 carry the first months.

### AI search

ChatGPT, Perplexity and Google's AI answers increasingly answer "who is a good plumber in Kfar Saba". They read the
same structured data and the Bing index, so MKT-4 matters for them too. No separate work for now.

## 3. Professionals (step 1, the important one)

The first 20 to 30 professionals come from the owner's own sales work; no advertising replaces it.

1. **Validation interviews** (docs/58 phase 0): 20 conversations; the gate is 10 who say "sign me up". Every yes is
   the first customer. **Owner**, MKT-7.
2. **Founders price** (decided, docs/53): ₪49 a month, locked for life, for the first 50 businesses in each area,
   after a free 30-day trial; the regular price is ₪69. The limit creates urgency.
3. **"We build your page for you."** Professionals do not like forms: the owner fills in the trades, cities, price
   list and photos from a phone call and WhatsApp pictures, and the professional only approves.
4. **Where to find them:** professionals' Facebook and WhatsApp groups, material suppliers in the area (electrical
   and plumbing shops), one professional recommending a colleague (the referral program, GROW-2, is being built on its
   own branch).
5. **The professionals' page `/pros`** (MKT-1, built): the promise (no commission, verified reviews only, inquiries
   straight to the professional), the three steps, the three plans, the launch trades and cities, three questions,
   and one button to the console's sign-up (`VITE_CONSOLE_URL`). It is linked from the directory's top bar and the
   footer of every page, pre-rendered by the worker, and is the link the owner sends in every message to a
   professional.

## 4. Customers (step 2)

1. **The professional is the best marketer.** Every review link a professional sends brings a customer to the site;
   a QR sticker on a van or a business card brings new ones. The share kit with QR (OPS-2) is being built on its own
   branch; review links are built (M-8).
2. **Local community groups** on Facebook and WhatsApp ("Raanana residents", parents' groups of Kfar Saba): someone
   asks "does anyone know a good plumber?" every day. Answer as a person with a link to the trade and city page, not
   with an advertisement. **Owner**, weekly, MKT-8.
3. **Local SEO** (section 2), from month 3 to 6.

## 5. Paid advertising (only after revenue)

ADR-0021 allows no recurring cost before revenue, and the gate is 20 paying businesses (P-5). Each needs the owner's
approval of the monthly budget first.

- **MKT-9, Google Ads:** a search campaign per trade and city in the launch area only, aimed at the same pages. A
  click in Israeli home services can cost from a few shekels to tens of shekels; check the real numbers in Google's
  Keyword Planner (free) before spending anything. Start with a small monthly budget, one month, and measure the cost
  per inquiry.
- **MKT-10, Meta ads (Facebook, Instagram)** to recruit professionals by area and trade; usually cheaper than Google
  for this audience.

## 6. Measurement and law

- **Measurement, free:** Search Console (MKT-3) for search; page views, contact starts and inquiries per business
  are counted without personal data by the monthly report (GROW-1, its own branch). Cloudflare Web Analytics (free,
  no cookies) can be switched on in the Cloudflare dashboard without code once the domain is live. No paid analytics.
- **Privacy:** amendment 13 of the Privacy Protection Law is in force. The terms of use and privacy policy
  (`docs/legal`) must be final before launch (L-1).
- **Anti-spam law** (Communications Law section 30A): no advertising messages by SMS, WhatsApp or email to people who
  did not agree first. A personal one-to-one message to a professional is fine; a list broadcast without consent can
  bring a lawsuit with damages of up to ₪1,000 per message without proof of harm. Rule for every outreach: one person,
  one personal message, stop at the first "no".

## 7. Order of work and what to measure

| Step | When | What |
|---|---|---|
| 0 | Now | MKT-1 (built), MKT-2 domain, MKT-7 interviews |
| 1 | Months 1 to 2 | 20 to 30 professionals in 2 to 3 trades and 4 cities, full pages; `/pros` in every message |
| 2 | Launch (after E-1) | MKT-3, MKT-4, MKT-5, MKT-6; QR kits to professionals; MKT-8 community groups |
| 3 | Months 3 to 6 | Reviews, price lists filled, watch Search Console; more trade and city pages pass the 3-business line |
| 4 | After 20 paying | MKT-9 and MKT-10 small tests, each with the owner's budget approval |

Measure monthly: paying professionals; inquiries per professional per month (under 3 and they leave); reviews
collected; Search Console impressions and clicks; trade and city pages that passed 3 businesses.

## 8. Tasks

| # | Task | Who | Status |
|---|---|---|---|
| MKT-1 | Thin-page noindex and sitemap rule, price sentence on lists, `/pros` page, IndexNow key file, submit script and weekly workflow | Claude | Built 2026-12-25 (`feat/mkt-1-seo-marketing`) |
| MKT-2 | Name and domain (D-1) | Owner | Open |
| MKT-3 | Google Search Console and sitemap | Owner | After MKT-2 and E-1 |
| MKT-4 | Bing Webmaster Tools; `SITE_ORIGIN`, `INDEXNOW_KEY` and `VITE_INDEXNOW_KEY` | Owner | After MKT-3 |
| MKT-5 | Google Business Profile for ProMarket | Owner | After MKT-2 |
| MKT-6 | Professionals link to their page from their profiles | Owner, with each professional | From launch |
| MKT-7 | 20 validation interviews, founders sign-ups | Owner | Open (docs/58 phase 0) |
| MKT-8 | Weekly presence in local community groups | Owner | From launch |
| MKT-9 | Google Ads test | Owner approves budget, Claude prepares | After 20 paying |
| MKT-10 | Meta ads test for professionals | Owner approves budget, Claude prepares | After 20 paying |
| MKT-12 | Hebrew marketing kit in `docs/marketing`: playbook, pilot kit, messages, customer acquisition, ads preparation | Claude | Built 2026-12-25 (`docs/marketing-kit-he`); the owner fills the blanks listed in its README |
| MKT-11 | Guide pages per trade (what to check before hiring, typical jobs and prices) once a trade has 10+ businesses | Claude | Later |
