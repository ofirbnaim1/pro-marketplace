# Project status

Updated 2026-12-24.

## In one paragraph

The repository was created on 2026-12-24 from a one-time copy of Tempo at `605099b` (2026-12-14), renamed to
ProMarket. The studio vertical is still in the code and leaves in the steps of `docs/57_Studio_Removal_Plan.md`.
The ProMarket specification is docs 50 to 58. No environment exists yet: `infrastructure/config` holds placeholders
and `deploy-development.yml` runs by hand only (docs/58 task E-1).

## Verified on 2026-12-24 (in the cloud workspace, before the first push)

- `pnpm install --frozen-lockfile`, infrastructure type-check and its 254 unit tests: green.
- Frontend: `check:generated`, build, test and lint of every workspace except e2e: green.
- .NET: not built locally (no SDK in the workspace); the first PR's CI job "Backend (.NET)" is the check.

## Studio removal progress

- SR-1 (2026-12-24): the customer app `apps/client-web` has no studio screens left (booking, classes, passes, room
  map, buddies, health declaration, milestones, check-in QR, referral); home is a placeholder until docs/51's search.
- SR-7b (2026-12-25, branch `chore/sr-7b-contract-cleanup`, migration 0162): `/s/<slug>` and `/api/v1/public/studios/*`,
  the Marketing module (public page settings, share links, source report), the studio brand and its icons are gone;
  `/s/<slug>` answers 301 to `/p/<slug>`; the client role is "לקוח"; `marketing.publish` and `reports.view` are gone.
  Notifications and empty contract fields are SR-7 (PR #35, migration 0131). docs/57 "SR-7b as built".

## In progress

- PERF-1 (2026-12-25, branch `feat/perf-1-load-and-observability`): load test of the anonymous hot paths on 2,000 and 20,000 fake businesses (`tools/perf/`, report `docs/perf/load-test-2026-12.md`): no index missing, counts query rewritten, `GET /public/directory/slugs` for the business sitemap (was at the Workers Free plan CPU limit); observability at $0 (docs/19 section 6): `Event`/`Outcome`/`ProblemCode` on the request line, five log metric filters and a dashboard row, `POST /public/client-errors` with the apps' reporter; four more alarms behind `logEventAlarmsEnabled` (off, $0.10 each, owner decision); Npgsql auto-prepare suggested after a dev check.
- M-7 WhatsApp channel (2026-12-25, branch `feat/m-7-whatsapp-channel`, migration `0163_whatsapp_channel.sql`): utility templates for `inquiry.new`, `inquiry.reply`, `review.request`; per-account opt-in with proof (contact form box, `/me/notifications`, console settings card; "הסר" withdraws); quiet hours, caps 5/h and 20/day per recipient and 300/day overall, at most once; push waits and steps in when WhatsApp is off, skipped or fails; signed webhook `GET/POST /api/v1/webhooks/whatsapp`. **Off everywhere** (`WHATSAPP_NOTIFICATIONS` unset) until the owner approves D-5 (≈ $0.0053 per delivered message to Israel) and a person writes the SSM secrets (security O-9); the three Hebrew templates to submit are in docs/56 section 2.1.
- CHF-1 (2026-12-25, branch `feat/contact-hours-favorites`, migration `0190_contact_hours_favorites.sql`): public contact phone with call and WhatsApp buttons (owner switch, off by default; taps counted, not inquiries: docs/53 section 9, owner decision), weekly opening hours with a "פתוח עכשיו" badge and emergency 24/7 flag (`openNow` and `emergency` directory filters, JSON-LD `openingHoursSpecification`), and customer favorites at `/me/favorites` (RLS on the account, in the export, deleted with the account). Console: `/o/:slug/business` sections "טלפון ליצירת קשר" and "שעות פעילות".
- QA final pass (2026-12-25, branch `qa/final-pass`): every journey walked in headless Chrome at 360 and 1280 px on the local stack (customer search → contact → phone sign-in → chat; Avi's inbox, editor, reviews and review links; a new professional's phone sign-up, onboarding, fake checkout; operator verification, moderation, subscriptions, failed renewal). Fixed: phone sign-in on in `dev:all`, the email choice with phone sign-in on, a top bar on `/p/...` and `/r`, price-line layout beside the preview, a console-wide `past_due` banner, the customer profile's join-a-business leftovers, demo businesses' missing billing accounts. Open: customer notification preferences need a business membership (`/me/notifications` is empty for customers); phone accounts have no name until a review asks for it.
- M-1 (PR #7, merged 2026-12-24): migration `0045_marketplace.sql` (trades, cities, businesses keyed by `organization_id` with RLS; launch trades and Sharon cities seeded), public trades/cities routes and the owner's business page, trades and cities routes; public page by slug is M-2.
- M-8 (2026-12-24, branch `feat/m-8-reviews`): migration `0108_reviews.sql` (review requests with a business-keyed phone HMAC, reviews with four scores and one reply, reports, `marketplace.business_ratings` view, encrypted verification numbers on businesses); public reviews and rating, `/r#<token>` review links, customer write/report, owner reviews/reply/report/requests/verification, operator verification and moderation queues under `/api/v1/platform/marketplace/*`; client-web `/p/<slug>` reviews section and `/r`, console `reviews` and `verification`, `/operator/*` in admin-web. Open: phone match is typed until M-6, automatic WhatsApp sending waits for M-7, verification key SSM parameter and IAM in the CDK stack (E-1).
- M-2 (2026-12-24): `GET /api/v1/public/businesses/{slug}` (anonymous, platform role; published = stored R-1 `listed` rechecked at read time: organization active, approved, live subscription; unknown and unpublished are the same 404 `business.not_found`) and the client-web page `/p/<slug>` in `src/features/business`; console editing of the page, the SEO worker (M-4) and contact (`/p/<slug>/contact`) are still open.
- M-2 console (2026-12-25, branch `feat/m-2-console-editor`): migration `0102_business_page_editor.sql` (`published` switch, media purpose `business_picture`); routes `PUT /business/publication`, `GET/PUT /business/pictures`, `DELETE /business/pictures/{mediaId}`; admin-web `/o/:slug/business` (details, trades and cities, price lines, pictures, listing status with links to verification and `/o/:slug/plans`, publish switch, 360 px preview) and first-run `/o/:slug/start` (details → trades & cities → prices → pictures → verification → publish), the checklist on Today, new businesses open the onboarding. Open: picture uploads need a media bucket (locally `media.unavailable` until a local store exists); `VITE_CLIENT_URL` enables the public-page link.
- M-3 (2026-12-24): migration `0103_directory.sql` (directory read model, refreshed in the owner's transaction and rebuilt in the daily retention run), `GET /api/v1/public/directory` (trade, city, `q`, `minRating`, keyset cursor, ranking v1 of docs/54 section 4) and `/directory/counts`; client-web `/` is the public search for visitors (the signed-in home shows the same panel), results at `/<trade>/<city>`, `/<trade>` and `/search?city=`; local demo data `tools/database/seed-local-directory.sql` (20 fictional businesses, guarded by `promarket.allow_demo_seed`).
- MKT-1 (2026-12-25, branch `feat/mkt-1-seo-marketing`): marketing plan `docs/61_Marketing_Plan.md` with tasks
  MKT-1 to MKT-11 (most are the owner's: domain, Search Console, Bing, Business Profile, interviews). Built: trade and
  city pages under 3 businesses are `noindex` and out of the sitemap; "how much does it cost" sentence on lists (worker
  and app); `/pros` landing page for professionals (client-web `src/features/pros`, pre-rendered by the worker, linked
  from the top bar and footer, button to `VITE_CONSOLE_URL`); IndexNow key file (`VITE_INDEXNOW_KEY`), submit script
  `tools/scripts/indexnow-submit.mjs` and weekly workflow `indexnow.yml` (idle until `SITE_ORIGIN` and `INDEXNOW_KEY`
  repository variables exist).
- MKT-12 (2026-12-25, branch `docs/marketing-kit-he`): Hebrew marketing kit in `docs/marketing/` (playbook with phases 0 to 4, call script, interview guide, one-pager, founders offer, first-hour guide, FAQ, message templates, customer acquisition, paid ads preparation); `docs/pilot/` (Tempo's studio kit) deleted. Midrag's 4% to 10% commission in docs/50 is unverified (its site refuses automated access), so the kit quotes no competitor figure. Open: the owner fills `[...]` and `<הדומיין>` placeholders and decides the founders price after cancel and return.
- M-4 (2026-12-25, branch `feat/m-4-seo`): client-web `public/_worker.js` writes the SEO head (title, description, canonical, hreflang he-IL, Open Graph, JSON-LD BreadcrumbList/ItemList/LocalBusiness subtype with AggregateRating only with reviews) and a pre-rendered body into the app's own index.html for `/<trade>/<city>`, `/<trade>` and `/p/<slug>` (404 + noindex on API 404, plain app on any other failure), serves `/robots.txt`, `/sitemap.xml` and `/sitemaps/{places,businesses}.xml`, and caches API reads in the free Cache API; `_routes.json` now sends `/*` to the worker except static files and signed-in screens (docs/54 section 5). Not verifiable locally: Vite dev does not run the worker.

- C-4 (2026-12-24, branch `feat/c-4-hebrew-copy-routes` on `integration/local-stack`, not merged: CI is down): Hebrew copy of both apps says עסק/לקוחות/בעלי מקצוע instead of studio words, the organization switcher is "החלפת עסק", the customer account moved to `/me` and `/me/notifications` (`/profile` paths redirect), the console's FAQ is ProMarket's (`apps/admin-web/src/features/help/faq.md`), and the studio reminder switches and audit labels are gone from the UI; notification template kinds and variables (class, pass) stay until SR-7 removes them from the API, and `/s/<slug>` stays until the public API drops `studios`.
- M-6 (2026-12-24, branch `feat/m-6-phone-sign-in`, migration `0106_phone_sign_in.sql`): phone sign-in by a six-digit code (docs/56 section 3): API routes `/api/v1/auth/phone/{start,verify,refresh}` and `/api/v1/me/phone{,/verify}`, hashed codes, attempt/resend/rate limits, audit; phone and code screens in both apps behind `VITE_PHONE_SIGN_IN=true`. Locally `PROMARKET_LOCAL_PHONE_SIGN_IN=true` logs the code and the API signs the tokens; the WhatsApp sender is written but off (cost D-5), and deployed environments answer 503 until the Cognito phone pool of docs/56 section 3.5 is approved and built.

- M-5 (2026-12-24, branch `feat/m-5-inquiries-chat`): inquiries and chat (migration `0105_inquiries.sql`, permission `inquiries.manage`): `POST/GET /api/v1/me/inquiries...` for the customer, `/api/v1/organizations/{id}/inquiries...` for the business, notifications `inquiry.new`/`inquiry.message`/`inquiry.reply`; client-web `/p/<slug>/contact`, `/me/inquiries`, `/me/inquiries/<id>`; console `/o/<slug>/inquiries`. Chat pictures and R-7 were built by INQ-2; R-3 (verified phone) waits for phone sign-in in deployed environments.
- Integration wiring (2026-12-25, branch `integration/local-stack`, migration `0120_marketplace_wiring.sql`): a won inquiry brings an account-bound review link 7 days later (14 for an unmarked one) from the Worker's daily run, with a `review.request` notice and a "write a review" card in the customer's chat (`POST /me/inquiries/{id}/review-link`); the directory row computes its rating from published reviews and the median first-reply minutes from inquiries, and is refreshed on review publish/hold/moderation, the first reply and operator verification decisions; directory cards show stars and the usual reply time; backend `Brand` accents follow the C-3 tokens; the directory header uses the C-3 mark. Locally the daily run runs with `pnpm dev:daily` (INQ-2): backdate `done_at` and run it.

- E-1 readiness (2026-12-25, branch `chore/e-1-readiness`): everything that needs no account is done: the API stack names and grants the verification data key and the phone sign-in key (the studio health key is gone), anonymous POSTs under `/api/v1/public/*` have a gateway route, placeholders are marked `E-1`, and `docs/59` is the ordered bring-up runbook with every SSM path and a cost table. Still needs the owner: accounts, D-1 domain, operator sign-in client for admin-web (E-D), and the anonymous gateway routes for phone sign-in and billing webhooks when D-5/D-4 turn them on.
- Demo photos (2026-12-26, branch `chore/demo-photos`): `pnpm dev:all` writes 69 real trade photographs (Openverse and Wikimedia Commons, CC BY/BY-SA/CC0/public domain; credits in `tools/local/demo-photos/manifest.json`) for the twenty demo businesses into the local picture store, so cards, business pages and the console look live. Local only; the seed still writes media rows without bytes.
- Local runner (2026-12-25, branch `chore/local-runner` on `integration/local-stack`): `pnpm dev:all` (tools/local/dev-all.mjs) starts PostgreSQL 18 (Docker or PROMARKET_DB_*), migrations, demo data (directory + demo accounts SQL, reviews/verification/review link through the API), the API on 5080 and both apps (5174, 5173) with a local stand-in for the Cognito Hosted UI (`/local-auth`, PROMARKET_LOCAL_SIGN_IN) and a folder picture store (MEDIA_LOCAL_DIRECTORY); both refuse to start unless PROMARKET_ENVIRONMENT=local outside Lambda. The worker is not run locally; its daily jobs run with `pnpm dev:daily` (INQ-2). Steps and demo users: docs/local-run/README.md.
- PRIV-1 (2026-12-25, branch `feat/priv-1-amendment-13`, migration 0150, issue #17): privacy for amendment 13. `GET /api/v1/me/export` (customer) and `GET /organizations/{id}/business/export` (owner, permission `business.export`), both step-up and audited; `DELETE /me` now erases the customer's messages and inquiry text in every business and anonymizes the inquiry-made person (business messages kept until retention, reviews as "former customer"); `PrivacyRetentionJob` in the daily `retention.daily` run (chat 24 months after last activity, unused review links 30 days after expiry, used links redacted after 180 days, phone challenges after a day) and a local-only picture sweep. Records of processing: docs/legal/data-inventory.md; Hebrew privacy policy sections 7 and 8 updated. No UI button for the exports yet.
- INQ-2 (2026-12-25, branch `feat/inq-2-photos-r7-worker`, migration `0161_inquiry_photos_r7.sql`): photos in inquiries (contact form and chat, both sides; media purpose `inquiry_photo` owned by the inquiry; 5 a send via `INQUIRY_PHOTOS_PER_MESSAGE`; in exports, erasure and retention; docs/56 section 1.2), rule R-7 in the daily run (pause after three unanswered inquiries, owner notice `business.paused`, resume by `POST /business/resume` or any answer; docs/56 section 1.3), and `pnpm dev:daily` (`PROMARKET_LOCAL_DAILY_RUN`, local only) to run the Worker's daily jobs and billing locally. Open: the Worker cannot delete released photos from S3 yet (security O-4, IAM change needs the owner).

## Next

- 2026-12-25: the repository is temporarily PUBLIC so GitHub Actions runs free (private-repo minutes ran out). When development is finished, switch it back to private (Settings > Danger Zone > Change visibility) and set an Actions budget. Owner decision.
- Deployed environments (E-1: AWS, Neon, Cloudflare, Cognito phone pool), real WhatsApp code sending (D-5 cost) and the real payment provider (D-4: Grow or PayPlus) are deferred by the owner to a later phase.

- SR-3 (2026-12-24): the studio API endpoints (booking, check-in, class, instructor, pass and pass import, progress,
  schedule, spot, buddy, health declaration, insight, member home, studio report) and their OpenAPI paths and schemas
  are gone; the in-app inbox moved to `NotificationEndpoints`/`InboxService`; PublicStudio keeps the page, brand,
  manifest, icons, links and cover (no public sessions or products; open join no longer grants a pass or books).
- SR-4 (2026-12-24): `Modules/Scheduling`, buddies, health declarations (service, forms, cipher, keys), the worker's
  scheduling consumer and its EventBridge schedule, and Marketing's session reads, milestones and attendance effects
  are gone; the person export and erase no longer touch bookings, passes, buddies or health. Left for SR-6/SR-7:
  Notifications (class/pass reminders, inbox session fields), Marketing links (session/offer targets, booking counts,
  product rewards), Media (class cover, instructor photo) and Retention still read `scheduling.*` or
  `people.health_declarations` in SQL; permissions like `schedule.view` still exist.
- SR-5 (2026-12-24): tests of the removed code are gone (unit Scheduling, health, pass import, report; integration
  flows and scheduling service tests; e2e sync2/3/5/6/8/9, pilot-p3, pilot-n24, pass import, health preview). Flows
  that still need class, pass or booking rows write them in SQL (`tests/ProMarket.IntegrationTests/Api/StudioRows.cs`).
- SR-6 (2026-12-24): one migration, `0001_baseline.sql`, replaces Tempo's 0001 to 0045 (platform schemas + M-1
  marketplace; no scheduling, buddies, check-in, health, session messages, referral rewards, staff profiles, studio
  permissions). Code no longer reads removed tables (class/pass reminders gone; inbox, link targets, public page product
  fields, source report bookings and media class/instructor pictures read as empty). Never edit the baseline; new
  migrations are numbered 0101 and up. (The contract fields, reminder kinds and reminder storage left in SR-7.)
- SR-7 (2026-12-25, branch `chore/sr-7-studio-leftovers` on `integration/local-stack`, not merged): the contract, the
  generated client and both apps lose the empty studio fields (inbox session and data, link session/offer targets,
  booking counts, public page products and rewards, reminder switches and timing); the notification catalog is the
  inquiry and review kinds and the groups are `bookings` and `studio`; migration 0131 drops
  `notifications.reminder_switches` and the reminder columns of `studio_settings`. Kept: the public `studios` paths and
  `/s/<slug>` (the customer app uses them for a business's own app, join, links, brand and manifest), the worker's
  `notifications.reminders_hourly` tick (infrastructure schedule), consent purpose `reminders`. Still to do: studio
  wording in docs 01 to 28 and the README.
- SR-2 (2026-12-24): the console's studio screens (timetable, classes, rooms, passes, publishing, reports, health
  declaration, booking policy) are gone from `apps/admin-web`; `/o/:slug/today` is a Hebrew placeholder dashboard.
- C-3 (2026-12-24, branch feat/c-3-brand-style): ProMarket brand in `packages/design-system` (tokens v5: navy,
  yellow, pink, green; Rubik self-hosted; pill chips, white fields), original P mark and both apps' icons and
  manifest colours (`#f4f2fb`); static board `docs/design/brand/preview.html`. Token names are unchanged (the accent
  id `sage` now holds the navy brand); the backend's studio-manifest colours (`Brand.cs`) still name the old sage.
- M-9 (2026-12-24, branch feat/m-9-plans-billing, migration 0109): ProMarket plans (trial ₪0/30 days, founders ₪49
  capped 50 per area, pro ₪69; team ₪129 retired by 0140) replace `pilot`; new businesses start `trialing`. Payment adapter
  `IPaymentProvider` with `FakePaymentProvider` (console page `/pay/fake/:token`, signed webhooks) and disabled
  Grow/PayPlus shapes; checkout, upgrade now / downgrade at period end, cancel and resume, invoices, credits, webhook
  inbox; daily job `billing.daily` (renewals, retries, R-2 grace, restriction, cancel, lead guarantee); console
  `/o/:slug/billing` and `/operator/subscriptions`. docs/53 section 8 is the as-built record.
- QA polish (2026-12-25, branch fix/qa-polish, migration 0130): customers' notification switches and push devices on
  the account (`/api/v1/me/notification-preferences`, `/api/v1/me/push-subscriptions`); first name after phone
  sign-up, inquiries need a name (`inquiry.name_required`); review links match a verified phone without typing;
  console menu "הצוות", roles on the Team plan only (undone by 0140), duplicates from the people list; prices "250 ₪" in both apps;
  reply time on the business page; empty uploads 400 `media.empty`; operator sign-out.
- No seat limits (2026-12-25, branch chore/no-seat-limits, migration 0140, decision P-9): no `staff.max` on any plan,
  Team plan retired (Team subscriptions move to Pro); invitations and role changes never checked against the plan;
  console billing shows founders and pro only, and "תפקידים" shows to owners and admins on every plan.
- E2E-1 journeys (2026-12-25, branch test/e2e-1-journeys, #18): Playwright on the local stack (dev-all `--reset`, own
  database `promarket_e2e`, ports 5090/5183/5184, folder `tests/e2e/.stack`), customer, reviews and moderation, new
  professional with fake checkout, approval and failed renewal, each at 360 and 1280 px; phone codes read from the
  stack log; CI job "End-to-end journeys" (Postgres service container). The Tempo specs (admin, client, sync4, sync7,
  screens, Cognito sign-in) are gone. Trap: public directory reads are cached 60 s (business page 5 min) in the browser.
- SEC-2 (2026-12-25, branch fix/sec-2-dast): ZAP baseline + authenticated active scan and 81 scripted hand checks
  (IDOR, JWT, rate limits, redirects, uploads, errors) of the local stack found nothing exploitable; the API now sends
  hardening headers, Pages headers use DENY/COOP/no camera, request logs show the real status. Rerun with
  `tools/security/dast-checks.mjs` and `tools/security/zap-baseline.mjs`; open: API Gateway's authorizer blocks the
  anonymous and phone sign-in routes once deployed (docs/security/dast-2026-12.md F-9).
- OPS-1 (2026-12-25, branch `feat/ops-1-operator-sign-in`, no migration): operators sign in to admin-web's
  `/operator/*` at `/operator/login` with the operator pool (`VITE_OPERATOR_COGNITO_*`), in a session of their own with
  expiry back to sign-in; the console's token never reaches `/api/v1/platform/*` (and locally `local-operator-web` is the
  only client the operator scheme accepts); docs/26 section 9.1. The footer no longer shifts (`.tp-site-body`, one
  screen tall) and client-web preloads its Rubik text faces (a late face rewrapped the home greeting on phones);
  mocked CLS limit now 0.02. Deployed use needs E-1 (an operator user and its `platform_admin.operators` row).
- SEC-3 follow-ups (2026-12-25, branch `fix/sec-3-followups`, no migration): the central security document
  [docs/security/README.md](../security/README.md) (threat model, every control, reviews and their status, how to
  re-run, open items); export buttons "ייצוא המידע שלי" (`/me`) and "ייצוא נתוני העסק" (console settings, owners) with a
  step-up that also works for phone sessions; R-4: phone review links need the account's verified phone where phone
  sign-in works (`REVIEWS_REQUIRE_VERIFIED_PHONE`, demo customers got verified demo phones); review phone hashes keyed
  by an SSM pepper (`/promarket/<env>/review-phone-pepper`, written in E-1); 10 codes and 15 wrong tries a day per
  phone; API Gateway routes the anonymous POSTs and (with `enablePhoneSignIn`) phone tokens to the API (SEC-2 F-9);
  `/openapi/v1.json` serves again; the phone example is `050-2345678`.
- Security review SEC-1 (2026-12-25, branch fix/sec-1-security-review, no migration): docs/security/review-2026-12.md.
  Fixed: the fake payment provider stops startup outside local/dev/tests; a review link refuses a typed phone that another
  account verified, and writes are limited per link (10/h) and per address (30/h); every API answer is `nosniff`.
  Open for the owner: R-4 (reviews only from a verified phone) once phone sign-in is deployed.
- Accessibility A11Y-1 (2026-12-25, branch feat/a11y-is5568, issue #16): IS 5568 / WCAG 2.1 AA pass of both apps.
  Focus ring is a real 2px `--focus` outline (survives forced colours), skip link and footer with "הצהרת נגישות" on
  every page, statement at `/accessibility` in both apps (coordinator details are placeholders the owner fills), the
  console's page is a `<main>`, field errors are `role="alert"` and the contact form focuses the first wrong field.
  Playwright project `a11y` (tests/e2e/specs/a11y) runs axe, keyboard, reflow and reduced-motion checks against
  `pnpm dev:all` with a local Chrome (`E2E_CHROME`).
- TRUST-1 (2026-12-25, branch `feat/complaints-licensed-badge`, migration `0210_complaints_licences.sql`, docs/55 sections 9 and 10): customer complaints about a job (flow, outcomes, 3 and 7 working-day targets as owner decisions) and the "מורשה" licensed badge (per-trade licence, operator approval, daily-run expiry, R-1 switch `LICENCE_REQUIRED_FOR_LISTING` default on, new trade `gaz`). Owner decisions are listed in the PR.
- Design review fixes (2026-12-25, branch fix/design-review-2026-12-25): one `Select` listbox in both apps, `NavTabs`
  for the team and the operator, shared `BackHeader` and `tp-composer` in the customer app, one date format
  (`formatInstant`), the team under one menu item, a next-action hero on the console's dashboard.
- Operator hardening (SEC-3, 2026-12-25, migration 0160): operator console behind a TOTP second factor with recovery codes
  and step-up, operator access log (`/operator/access-log`), security procedures, incident and backup runbooks, account
  checklist, local restore drill (`tools/ops/restore-drill-local.sh`). Owner items: Neon restore rehearsal, account checklist,
  lawyer review of the procedures and notices, GitHub plan for branch protection.

Studio removal SR-1 to SR-7, then brand (C-3), then phase 1 tasks once the environment exists.

- **2026-12-25 (TERMS-1, PR open, not merged):** `/terms` and `/privacy` in both apps from one source (`packages/legal`, flag `VITE_LEGAL_PUBLISHED`, off by default), acceptance with stored version (migration 0200), console "הכללים שלך" and client `/how-it-works`. Lawyer points: docs/legal/README.md.
- Integration findings (2026-12-25, branch fix/integration-findings-2026-12-25): IANA zones resolve on Windows through `TimeZones` (TimeZoneConverter, stored value stays IANA); `/openapi/v1.json` generates again (no `default` on `JsonElement` record parameters); reviews keep 400 `review.name_required` (public name), inquiries keep the email fallback.
