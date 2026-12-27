# Decisions already made

The owner made these. Don't re-open them without a new reason; record any change here and, for architecture, in an ADR.

## Product (2026-12-21 to 2026-12-24)

- **P-1:** revenue is a flat monthly subscription paid by the professional. No commission, no pay-per-lead at launch.
- **P-2:** the customer chooses from a rated directory, like Midrag. No automatic routing to N professionals.
- **P-3:** paid extra leads (shared with at most two, refunds for invalid leads, fixed price, monthly cap) is a phase 3
  option only.
- **P-4:** launch area Raanana, Kfar Saba, Hod Hasharon, Herzliya; two or three trades.
- **P-5:** $0 recurring cost until 20 paying businesses (ADR-0021 kept).
- **P-6:** independent repository; code copied once from Tempo; no shared history, packages or environments.
- **P-7:** Hebrew, right to left, phone first; every console works at 360 px and 1280 px (Tempo D15 kept).
- **P-8 (2026-12-24):** the visual style follows the spirit of the Israeli investing app Blink (owner): navy base,
  sunny yellow accent (fills only, navy text), hot pink and green secondaries, white rounded cards, pill buttons,
  Rubik. An original identity: never Blink's logo, name or artwork (docs/design/brand/README.md).
- **P-9 (2026-12-25):** no limit on the number of users (owners, admins, staff) per business on any plan, and no Team
  plan. The plans are `trial` (ILS 0, 30 days), `founders` (ILS 49, price locked, 50 per area) and `pro` (ILS 69).
  Migration 0140 removes `staff.max` and moves any Team subscription to Pro (docs/53 section 2).
- **R-4 verified phone (2026-12-25, owner: "the main thing is that we're trustworthy"):** a review from a link sent to
  a phone is written only by the account whose phone, verified by a code, is the one the link went to; no typed-number
  fallback where phone sign-in works. `REVIEWS_REQUIRE_VERIFIED_PHONE` (unset = follows phone sign-in) keeps the typed
  fallback only where phone sign-in answers 503 (docs/55 section 8; closes SEC-1 F-4).

- **MKT (2026-12-25, docs/61):** professionals first, customers second; no paid advertising before 20 paying
  businesses (P-5), each campaign with a budget approval. A trade and city page is offered to search engines only from
  3 listed businesses. Outreach is one personal message per person (anti-spam law), never a broadcast list.
- **Home "what happened?" (2026-12-26, owner chose direction A of the design study, canvas
  https://claude.ai/artifact/2vvKpDUq91MrjfosrbEbd8):** the customer home leads with a free-text box (text, voice,
  photos) that guesses the trade and urgency and shows three pros with why each fits; choosing one fills the contact
  form. The reading is Hebrew keywords in the browser (`features/directory/intake.ts`), $0. A language-model reading
  bills per search and waits for the owner's cost approval (P-5).
- **Calm palette (2026-12-26, owner chose "quiet navy" over sage/sand and calm blue):** the app was too loud. Navy
  `#2b2466` stays the one brand colour and soft yellow `#f2c94c` is only the main call to action; pink is gone (the
  `taupe` tokens are now soft lavender), the canvas is `#f6f5f9`, `tp-band` is a light lavender section, and no
  decorative blobs. New screens keep large colour areas out: colour marks actions and state, not decoration.
- **Contact form like a booking app (2026-12-27, owner):** modelled on an online massage booking the owner found
  easy. Four steps, one question each: what, where, when, send. A tap on an answer moves on by itself (no "continue"
  until there is an answer); the bar on top shows each answer given and opens its step again. "Where?" is skipped
  when the business has one city and one trade; "when?" lists the soonest first and is never pre-chosen. Sign-in
  stays on send, not first: a new visitor meeting an SMS code up front would leave.

- **UX-1 console and operator pass (2026-12-25):** every inner screen starts with `PageHeader` and a back arrow
  ("חזרה": history-aware, with a parent page as fallback); the business's page is "דף העסק" in the console and the
  operator screens (the customer app still says "עמוד העסק", to align); the operator lands on `/operator` with the
  queue counts and works the queues as a table on a computer and cards on a phone. Wording rules:
  `docs/design/hebrew-copy-guide-console.md`; benchmark: `docs/design/benchmark-console-2026-12.md`.
- **UX-1 (2026-12-25, owner: "no back arrows, can't see the cards as a list, the wording looks very AI"):** every
  non-root customer screen has a back arrow (`shared/BackButton`: one step back in the app's history, else the parent
  path; label "חזרה"); directory results have a cards/list switch kept in `localStorage` (list first on a phone, cards
  on a computer), a sort (`sort=recommended|rating|reviews|reply` in the address and the API), a result count, and the
  business page has a fixed contact bar on a phone. Hebrew copy follows `docs/design/hebrew-copy-guide.md`: plural
  imperatives, one word per thing, no exclamation marks. Benchmark: `docs/design/benchmark-customer-2026-12.md`.

## Architecture

- The Tempo stack is kept: .NET 10 on Lambda, Neon Postgres with RLS, Cognito Essentials with our own sign-in screen,
  React 19 + Vite PWAs on Cloudflare Pages, AWS CDK in TypeScript, GitHub Actions with OIDC (ADRs 0001 to 0028).
- Each professional's business is an organization (tenant). Customers are global accounts. The directory is the only
  cross-tenant read model (docs/54).- D-4 (owner, 2026-12-24): the payment adapter is built now with a fake (simulated) provider; Grow or PayPlus is
  connected later. `PROMARKET_PAYMENT_PROVIDER` picks it (`fake` locally/dev/tests, `manual` elsewhere).

- **D-2 (2026-12-24):** phone sign-in with a six-digit code sent by WhatsApp, for customers and professionals; email
  and passkey stay (docs/56 section 3). The WhatsApp sender stays off until the owner approves its cost (D-5).
- **SEC-3 (2026-12-25):** operators need their own TOTP second factor, checked by the API (not only by Cognito): an
  authenticator app plus ten single-use recovery codes, a code from the last 10 minutes for any change or export, and an
  append-only operator access log (route names and ids only). It is off only with `PROMARKET_ENVIRONMENT=local` and
  `PROMARKET_OPERATOR_MFA=off`. Migration 0160. Proposed data-security level: medium (lawyer to confirm). Details:
  `docs/security/security-procedures.md`; incidents and restore: `docs/runbooks/`.

- **2026-12-25 (TERMS-1):** terms and privacy come from one Hebrew source in docs/legal (generated into `packages/legal`); acceptance is stored per account and version with a content hash, no IP; a newer version blocks until accepted; pages stay hidden unless `VITE_LEGAL_PUBLISHED` is `true` or `draft`.
## UI wording and patterns (2026-12-25)

One term and one pattern for one thing across the whole app:

- **Customers:** the business's customers are "לקוחות" everywhere (menu, page, dialogs, import, tags); never "אנשים"
  or "אדם". The inbox is "פניות מלקוחות".
- **One checklist:** the onboarding card on the dashboard ("מעלים את העסק לאוויר") is the only checklist; the
  studio-era setup checklist is gone from the team page.
- **One date format:** calendar dates read `DD.MM.YYYY` (`formatDate` / `formatInstant` in `shared/utilities/dates.ts`,
  Israel's calendar by default; `formatInstantTime` adds the time). No `Intl` month names in the UI.
- **One select:** every dropdown is the design system's `Select` (button plus listbox, keyboard and typeahead), never a
  native `<select>`. Tests choose with `chooseOption` from `src/test/select.ts`.
- **One waiting-for-reply number:** conversations with a customer message not read yet (`unreadConversations`); the menu
  badge, the inbox headline and the dashboard show it with `waitingText`.
- **Team = one menu item** ("הצוות") with tabs inside (members, invitations, roles on the Team plan).

## Open

D-1 name and domain, D-3 launch trades, D-4 which real payment provider (Grow or PayPlus), D-5 WhatsApp cost
(`docs/58_Roadmap_and_Build_Plan.md`).

## Process

- **2026-12-24:** standing approval for Claude to squash-merge its own PRs once all five CI jobs are green, for
  the studio removal and the approved tracks A and B; cost, environments and product decisions still wait for the owner.

## Abuse protection (OPS-1, 2026-12-25)

- Cloudflare Turnstile (free) guards the code request, inquiry, review and open-a-business routes; the API fails closed
  (503 `captcha.unavailable`) when deployed without the secret, and only a local API with no secret skips it.
- Phone sign-in has daily caps per number and per address and a daily send budget for everyone (500 codes, the kill
  switch), counted before the sender; see docs/runbooks/abuse-protection.md for values, cost and the owner's steps.
- A business's phone is never published (R-6): no reveal endpoint exists, and a test fails if a public type gets a phone.
- The eleventh CloudWatch alarm (sign-in abuse, US$0.10 a month) is built but off until the owner approves it.
