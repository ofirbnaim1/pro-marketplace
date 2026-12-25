# @promarket/e2e

End-to-end tests for `apps/client-web` and `apps/admin-web` with Playwright, on the **local stack** of
[docs/local-run](../../docs/local-run/README.md): PostgreSQL, the migrations and demo seed, the API with the local
sign-in page and the local phone code sender, local pictures, and both apps on their Vite dev servers. Nothing reaches
AWS, Cognito or WhatsApp, and nothing bills. CI runs it on every pull request to `main` (job "End-to-end journeys",
`.github/workflows/pull-request.yml`).

## Run it

```sh
pnpm install
pnpm --filter @promarket/e2e run e2e:install                 # once: downloads Chromium
PROMARKET_DB_MASTER_USER=postgres PROMARKET_DB_MASTER_PASSWORD=<superuser password> \
  pnpm e2e --project=journeys-360 --project=journeys-1280    # from the repo root
```

Playwright starts the stack itself with `node tools/local/dev-all.mjs --reset` and stops it at the end, so **every run
starts from a fresh database** with the demo data. It needs a PostgreSQL 18 server at `PROMARKET_DB_HOST` (default
`localhost:5432`) and its superuser (default `promarket`/`promarket`, the user of `docker-compose.local.yml`; with Docker,
`docker compose -f docker-compose.local.yml up -d postgres` first). The suite uses its own database (`promarket_e2e`,
`PROMARKET_DB_NAME`), its own ports (API 5090, console 5183, customer app 5184; `PROMARKET_API_PORT`,
`PROMARKET_ADMIN_PORT`, `PROMARKET_CLIENT_PORT`) and its own folder `tests/e2e/.stack/` (pictures, demo state, the
stack's output), so a running `pnpm dev:all` and its data are left alone. The first run builds the .NET projects.

| Variable                                       | What it does                                                                                                                                                                        |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `E2E_CHROME=/usr/bin/google-chrome`            | Use an installed Chrome where Playwright's Chromium cannot be downloaded                                                                                                            |
| `E2E_REUSE_STACK=1` and `E2E_STACK_LOG=<file>` | Use a stack that already runs on the ports above, with its output in `<file>` (quick reruns; the database is then not fresh, and phone sign-in allows 20 codes an hour per address) |
| `E2E_NO_SERVERS=1`                             | Start no stack (the `mocked` and `design-system` projects)                                                                                                                          |

Other scripts: `e2e:headed` (watch the browser), `e2e:report` (the last HTML report), `lint` (type check and ESLint).

## The journeys (`specs/journeys/`)

The journeys verified by hand on 2026-12-25 (`docs/local-run/screenshots/journeys/`), each a test that runs twice:
project `journeys-360` (a phone, touch) and `journeys-1280` (a computer), the two widths of D15. Each opens a browser
context per person (customer, professional, operator) and checks on the main screens that nothing is wider than the
screen.

1. **Customer** (`customer.spec.ts`): search by trade and city, results, business page, contact form signed out,
   phone sign-in with the code from the API log and a first name, back to the kept form, send, the inquiry's chat and a
   follow-up; the demo professional (local sign-in as אבי) finds it in the console, replies and marks it won; the
   customer sees the reply.
2. **Reviews and moderation** (`reviews.spec.ts`): the professional creates a review link; the customer opens it,
   signs in by phone with the number it was sent to and writes the review; it shows on the business page ("בהזמנת
   העסק") and the review count goes up there and in the directory; the professional reports it, the operator hides it
   from the report queue, and it is gone from the page.
3. **New professional and billing** (`new-professional.spec.ts`): phone sign-up in the console, a new business, the
   onboarding (details, trades and cities, prices skipped, a picture, verification), the professional plan paid in the
   fake checkout with a card whose renewals fail; not in the directory until the operator approves the verification,
   then listed with a public page; a customer writes to it; in the operator's subscriptions the renewal comes due and is
   declined, so the business is past_due (listed under "ממתינים"), and its owner sees the banner in the console and on
   the billing page while the business stays listed.

**Phone sign-in codes** are read from the stack's output (`tests/e2e/.stack/stack.log`): the local code sender writes
`LOCAL PHONE SIGN-IN CODE for 050-…: 123456` there, as a developer reads it in the terminal.

**Data**: every name, phone (`0500` and six digits) and slug a run creates carries a run tag, so a rerun on a reused
database does not meet the last one. The demo seed is fictional.

**Caching**: the public directory is cacheable for 60 seconds and a business page for 5 minutes, so a look after a
change (a new review, an approval) is a new visitor's context, the way another customer would see it.

**Selectors** are by role and Hebrew accessible name; `data-testid` only where a role cannot reach an element (the
hidden picture input).

## Other projects

- `design-system` (`specs/design-system/`): the design system's preview page from disk, axe at phone width.
- `pwa` (`specs/pwa/`): both apps install on a phone, by Chrome's own check (full Chromium).
- `mocked` (`specs/mocked/`): the console build with every API answer mocked; layout shift while it loads. CI's
  frontend job runs it with `E2E_NO_SERVERS=1`.
- `a11y` (`specs/a11y/`): see below.

## Accessibility on the local stack (IS 5568)

Project `a11y` (`specs/a11y/`, task A11Y-1) needs no AWS: it runs against `pnpm dev:all` and signs in the fictional
demo people through the local sign-in page (`support/local-stack.ts`). `screens.spec.ts` opens every customer,
professional and operator screen at 360 and 1280 px, checks `lang`/`dir`, a `<main>` and an `h1`, fails on serious or
critical axe findings (WCAG 2.1 A and AA) and on sideways scroll at 320 px (reflow, zoom). `keyboard.spec.ts` checks
the skip link, a visible focus ring on every Tab stop, announced and focused form errors, reduced motion and the
footer's link to the accessibility statement.

```sh
pnpm dev:all                                   # in another terminal
E2E_NO_SERVERS=1 E2E_CHROME=/usr/bin/google-chrome pnpm e2e --project=a11y
```

`E2E_CHROME` uses a Chrome already on the machine instead of Playwright's download. With non-default ports set
`PROMARKET_API_PORT`, `PROMARKET_CLIENT_PORT` and `PROMARKET_ADMIN_PORT` as for `dev:all`. `E2E_A11Y_REPORT=<file>`
also writes every axe finding, moderate and minor ones too, as JSON lines.

`support/axe.ts` audits a screen against WCAG 2.2 A and AA; a serious or critical violation fails the test.

## Never commit

`test-results/`, `playwright-report/` and `.stack/` (traces, screenshots, the stack's output with sign-in codes) are
gitignored. They hold only fictional demo data, but do not attach them to issues either.
