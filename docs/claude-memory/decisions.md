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

## Architecture

- The Tempo stack is kept: .NET 10 on Lambda, Neon Postgres with RLS, Cognito Essentials with our own sign-in screen,
  React 19 + Vite PWAs on Cloudflare Pages, AWS CDK in TypeScript, GitHub Actions with OIDC (ADRs 0001 to 0028).
- Each professional's business is an organization (tenant). Customers are global accounts. The directory is the only
  cross-tenant read model (docs/54).- D-4 (owner, 2026-12-24): the payment adapter is built now with a fake (simulated) provider; Grow or PayPlus is
  connected later. `PROMARKET_PAYMENT_PROVIDER` picks it (`fake` locally/dev/tests, `manual` elsewhere).

- **D-2 (2026-12-24):** phone sign-in with a six-digit code sent by WhatsApp, for customers and professionals; email
  and passkey stay (docs/56 section 3). The WhatsApp sender stays off until the owner approves its cost (D-5).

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
