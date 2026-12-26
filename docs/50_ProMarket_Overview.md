# ProMarket: Project Overview

> **Status:** Baseline specification, 2026-12-24
> **Audience:** Product, engineering and AI coding agents
> **Read first.** This file replaces `00_Project_Overview.md` as the entry point. Documents 01 to 28, 30, 34, 36 and
> 39 and the ADRs were copied from the Tempo platform on 2026-12-24 and describe the platform core that ProMarket
> keeps. Where they talk about studios, classes or members, read "business", "service" and "customer", and where they
> conflict with documents 50 and up, documents 50 and up win.

## 1. What ProMarket is

ProMarket is a marketplace for home and personal service professionals in Israel (plumbers, electricians, air
conditioning technicians, handymen and so on). A professional pays a small fixed monthly subscription, publishes a
business page and is rated by verified customers. A customer searches by trade and city, compares professionals by
rating, and contacts the one they choose. There is no commission on jobs and no fee per lead.

The product competes with Midrag, which charges professionals a commission of 4% to 10% on every deal closed through
the site. ProMarket's promise to professionals: one known price a month, every job is yours, cancel any time.

## 2. Product decisions (made by the owner)

| # | Decision | Date |
|---|---|---|
| P-1 | Revenue is a flat monthly subscription paid by the professional. No commission, no pay-per-lead at launch. | 2026-12-21 |
| P-2 | The customer chooses: a directory with ratings, like Midrag. No automatic routing of a request to N professionals. | 2026-12-21 |
| P-3 | A paid extra-leads add-on (each lead shared with at most two professionals, refund for invalid leads, fixed price, monthly cap) is an option for phase 3 only, once an area has enough demand. | 2026-12-24 |
| P-4 | Start in one area (Raanana, Kfar Saba, Hod Hasharon, Herzliya) with two or three trades. | 2026-12-21 |
| P-5 | $0 recurring cost until there are 20 paying professionals (Tempo ADR-0021 kept as is). | 2026-12-21 |
| P-6 | A new, independent repository. Code was copied once from Tempo; the two projects do not share history, packages or environments. | 2026-12-24 |
| P-7 | Hebrew, right to left, phone first. Every screen works at 360 px and 1280 px (Tempo D15 kept). | 2026-12-24 |

## 3. Actors

| Actor | In the Tempo core | What they do |
|---|---|---|
| Customer | Account (Identity) with no organization membership | Searches, reads reviews, contacts professionals, writes a review after a job. |
| Professional (owner) | Organization owner | Opens a business, fills the business page, pays the subscription, answers inquiries. |
| Professional (staff) | Organization member with a staff role | Answers inquiries for the business (team plan, later). |
| Platform operator | Operator pool (PlatformAdmin) | Approves businesses, moderates reviews, handles billing exceptions. |

## 4. System shape

The Tempo shape is kept unchanged: a .NET 10 modular monolith on AWS Lambda behind API Gateway HTTP API, a Worker
Lambda fed by SQS, Neon serverless Postgres with `tenant_id` columns and row-level security, Cognito Essentials with
the app's own sign-in screen, React 19 + Vite PWAs on Cloudflare Pages, AWS CDK in TypeScript, GitHub Actions with
OIDC. See `02_System_Architecture.md` and `05_Backend_Architecture.md`.

```mermaid
flowchart LR
    C[Customer web app<br/>apps/client-web] --> API
    P[Pro console<br/>apps/admin-web] --> API
    O[Operator console] --> API
    API[ProMarket.Api<br/>Lambda] --> DB[(Neon Postgres<br/>RLS)]
    API --> Q[SQS] --> W[ProMarket.Worker<br/>Lambda]
    W --> DB
    W --> WA[WhatsApp Cloud API]
    API --> PAY[Payment provider<br/>Grow or PayPlus]
    API --> S3[(S3 pictures)]
    EDGE[Cloudflare Pages worker<br/>SEO prerender] --> API
```

### 4.1 Tenancy mapping

- Each professional's business is one **organization** (tenant). Everything a business owns (its page, its
  inquiries, its subscription, its pictures) carries its `tenant_id` and is protected by RLS exactly as in Tempo.
- **Customers are global.** A customer is an account with no membership. Their reviews and inquiries are stored in
  the target business's tenant, with the customer's account id, so the business sees them under RLS and the customer
  sees their own through a customer-scoped read.
- **The directory is a cross-tenant public read model** (`marketplace.directory_entries`), written by the Worker from
  tenant data and holding only public fields. It is the only cross-tenant table read without a tenant context
  (docs/54).

## 5. What is kept from Tempo, adapted, built new or removed

| Area | Tempo source | Status |
|---|---|---|
| Infrastructure, CI, quality gates, fixed-cost guard | `infrastructure/`, `.github/`, `.claude/agents/` | Kept |
| Tenancy, RLS, permissions | `BuildingBlocks/Tenancy`, docs/04 | Kept |
| Identity and sign-in screen | Modules/Identity, docs/26, docs/36 | Kept; phone sign-in added (docs/56, open decision D-2) |
| Organizations, roles, invitations, owner transfer | Modules/Organizations, docs/27 | Kept |
| People, consent, export and erase, account deletion | Modules/People, docs/27 | Kept; health declaration and buddies removed |
| Billing and entitlements | Modules/Billing, docs/28 | Kept; ProMarket plans and a provider adapter added (docs/53) |
| Notifications: inbox, web push, templates, quiet hours | Modules/Notifications, docs/30 | Kept; WhatsApp channel added (docs/56) |
| Pictures on S3 | Modules/Media | Kept |
| Operators, audit, support, retention | PlatformAdmin, Audit, Support, Retention | Kept |
| Public business page, share links with sources, QR | Modules/Marketing (studio public page) | Adapted to the business page (docs/52) |
| Import CSV, tags and notes | docs/34 | Kept, used later for review requests |
| Design system, API client generated from OpenAPI | `packages/` | Kept; brand changed (task in docs/58) |
| Directory and search, SEO pages | none | New (docs/54) |
| Reviews and trust | none | New (docs/55) |
| Inquiries and customer-pro messages | none | New (docs/56) |
| Scheduling, classes, passes, booking, waitlist, check-in, spots, progress, health declaration, white label, merchant payments | Studio vertical | Removed (docs/57) |

## 6. Environments

ProMarket has its own AWS account, Neon project, Cognito pools and Cloudflare Pages projects. Until they exist,
`infrastructure/config/*.ts` holds placeholders (account `111111111111`, Neon project `promarket-dev-placeholder`)
and `deploy-development.yml` runs only by hand. Filling them is task E-1 in docs/58; the ordered checklist, every
SSM parameter and the cost table are in [docs/59](59_Environment_Bring_Up_Runbook.md).

## 7. Documents

| Doc | Content |
|---|---|
| 50 | This overview |
| 51 | Product specification: journeys, screens, rules |
| 52 | Marketplace domain, data and API |
| 53 | Professional subscription and payments |
| 54 | Directory, search and SEO pages |
| 55 | Reviews and trust |
| 56 | Inquiries, messages, WhatsApp and phone sign-in |
| 57 | Studio removal plan (the code that leaves the copy) |
| 58 | Roadmap and build plan |
| 61 | Marketing plan: SEO, recruiting professionals, customers, paid ads after revenue; MKT tasks |
| [security/README.md](security/README.md) | Security in one place: threat model, every control, reviews (SEC-1, SEC-2) and their status, how to re-run the checks, open items |
