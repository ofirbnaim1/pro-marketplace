# Roadmap and Build Plan

> **Status:** 2026-12-24. Phases and gates from the business plan; engineering tasks per phase. Owner decisions are
> marked D-n and listed in `docs/claude-memory/decisions.md` as they are made.

## Phases and gates

| Phase | Goal | Gate to the next phase |
|---|---|---|
| 0. Validation (weeks 1 to 3) | 20 interviews with professionals in the Sharon | 10 of 20 say "sign me up" at the founders price |
| 1. Manual concierge (weeks 3 to 8) | Landing page, inquiries routed by hand on WhatsApp | 30 active professionals, 50 inquiries, a third of them won |
| 2. First product (months 2 to 4) | The app replaces the manual work; charging starts | 20 paying businesses: spending is allowed from here |
| 3. Growth in the area (months 4 to 8) | Tools, SEO, referrals; option P-3 | 100 paying, monthly churn under 5% |
| 4. New areas (month 8 on) | Each new city starts again at phase 1 | |

## Engineering tasks

### Now (no environment needed)

| # | Task | Docs |
|---|---|---|
| C-1 | Baseline copy of Tempo, renamed, CI green | 50 |
| C-2 | Studio removal SR-1 to SR-7 | 57 |
| C-3 | Brand: name, logo, colours in `packages/design-system` (the copied logo is Tempo's) | 25 |
| C-4 | Hebrew copy and routes of the two apps for ProMarket | 51 |

### Phase 1

| # | Task | Docs |
|---|---|---|
| E-1 | Own AWS account, Neon project, Cognito pools, Cloudflare Pages projects; fill `infrastructure/config`, restore the deploy trigger | 50 section 6, [59](59_Environment_Bring_Up_Runbook.md) |
| M-1 | `marketplace` schema: trades, cities, businesses, trades and cities per business, price lines, pictures; seed launch trades and cities | 52 |
| M-2 | Business page: console editing and public page `/p/<slug>` (from Tempo's public studio page) | 51, 52 |
| L-1 | Terms of use and privacy policy for a marketplace with reviews (Privacy Protection Law amendment 13) | 55 |

### Phase 2

| # | Task | Docs |
|---|---|---|
| M-3 | Directory read model, directory API, ranking v1 | 54 |
| M-4 | SEO pages and sitemap in the Cloudflare worker | 54 |
| M-5 | Inquiries and chat, customer "My inquiries" | 56 |
| M-6 | Phone sign-in (after D-2) | 56 |
| M-7 | WhatsApp channel: built 2026-12-25 (migration 0163, opt-in, templates, webhook, push fallback), **off until D-5**; turning it on is a config PR after the owner approves the cost | 56 section 2.1 |
| M-8 | Reviews, review requests, moderation, verification queue | 55 |
| M-9 | ProMarket plans, lead guarantee, provider adapter (after D-4) | 53 |
| A-1 | Download page `/app` in both apps (D-6, built 2026-12-25) | 61 |
| A-2 | Both apps on Google Play as TWAs (after D-1 and E-1; $25 once) | 61 section 4 |

### Phase 3

Monthly report for professionals, quotes and reminders, referral program, paid extra leads LLD (P-3).

### Marketing (docs/61)

| # | Task | Who | When |
|---|---|---|---|
| MKT-1 | Thin pages out of the index, price sentence on lists, `/pros` landing page, IndexNow | Claude | Built 2026-12-25 |
| MKT-2 | Name and domain (D-1) | Owner | Before E-1 |
| MKT-3 | Google Search Console, sitemap | Owner | After MKT-2, E-1 |
| MKT-4 | Bing Webmaster Tools, IndexNow variables | Owner | After MKT-3 |
| MKT-5 | Google Business Profile for ProMarket | Owner | After MKT-2 |
| MKT-6 | Professionals link to their page from their own profiles | Owner | From launch |
| MKT-7 | 20 validation interviews, founders sign-ups | Owner | Phase 0 |
| MKT-8 | Weekly presence in local community groups | Owner | From launch |
| MKT-9, MKT-10 | Google Ads and Meta ads tests, each with a budget approval | Owner, Claude prepares | After 20 paying |
| MKT-11 | Guide pages per trade once a trade has 10+ businesses | Claude | Later |

## Open decisions

| # | Question | Needed by |
|---|---|---|
| D-1 | Final product name and domain | Before E-1 |
| D-2 | Phone sign-in: WhatsApp code, SMS, or email first (decided 2026-12-24: WhatsApp code) | Before M-6 |
| D-3 | Launch trades | End of phase 0 |
| D-4 | Payment provider: Grow or PayPlus | Before M-9 |
| D-5 | WhatsApp Cloud API cost approval: about $0.0053 per delivered utility template to Israel (docs/56 section 2.1), capped at 300 a day | Before turning on M-7 and M-6's sender |
