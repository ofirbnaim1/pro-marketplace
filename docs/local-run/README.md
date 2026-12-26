# Running ProMarket locally / הרצת ProMarket על המחשב

One command starts the whole app on a developer machine: PostgreSQL 18, the migrations, demo data, the API and both
web apps, with a local sign-in page instead of Cognito. Development only; nothing here bills or reaches AWS.

פקודה אחת מרימה את כל האפליקציה על המחשב: מסד נתונים, מיגרציות, נתוני דמו, ה-API ושתי האפליקציות, עם דף
התחברות מקומי במקום Cognito. לפיתוח בלבד; שום דבר כאן לא עולה כסף ולא פונה ל-AWS.

## 1. Prerequisites / דרישות מוקדמות

| Tool / כלי | Version | Notes |
|---|---|---|
| Node.js | 22 or later | https://nodejs.org |
| pnpm | 10 or later | `corepack enable` (comes with Node) |
| .NET SDK | 10 | https://dotnet.microsoft.com/download |
| Docker Desktop **or** PostgreSQL 18 | | Docker: nothing else to do. Without Docker: a local PostgreSQL 18 and its superuser, see section 5 |

Windows: run everything from the VS Code terminal (PowerShell, cmd or Git Bash all work; WSL is not needed). The
runner is a Node script, so there is no bash requirement.

ב-Windows: מריצים מהטרמינל של VS Code (PowerShell, cmd או Git Bash). אין צורך ב-WSL.

## 2. The one command / הפקודה

```bash
pnpm install
pnpm dev:all
```

The first run builds the .NET projects and takes a few minutes. When it is ready it prints the URLs and the demo
people. Ctrl+C stops everything.

בהרצה הראשונה יש בנייה של פרויקטי ה-.NET וזה לוקח כמה דקות. בסוף מודפסים הכתובות והמשתמשים לדוגמה. Ctrl+C
עוצר הכול.

| Option | What it does / מה זה עושה |
|---|---|
| `pnpm dev:all --reset` | Fresh database and demo data / מסד נקי ונתוני דמו מחדש |
| `pnpm dev:all --no-seed` | No demo data / בלי נתוני דמו |
| `pnpm dev:all --no-apps` | Database and API only / רק מסד ו-API |

## 3. Addresses / כתובות

| What | URL |
|---|---|
| Customer app (client-web) / אפליקציית הלקוחות | http://localhost:5174 |
| Console (admin-web) / קונסולת בעלי המקצוע | http://localhost:5173 |
| Operator queues / תורי המפעיל | http://localhost:5173/operator/login (the team's own sign-in / כניסת צוות) |
| API health / OpenAPI | http://localhost:5080/api/v1/health · http://localhost:5080/openapi/v1.json |
| Local sign-in page / דף ההתחברות המקומי | opens from the "התחברות" button in either app |

Each app calls the API through its own Vite dev server (`/api`, `/local-auth`, `/local-media` are passed to port
5080), so there is no CORS setup.

## 4. Demo people / משתמשים לדוגמה

All fictional, no password. Press "התחברות" and pick one; or type any email to sign up as a new person.
כולם בדויים ובלי סיסמה. לוחצים "התחברות" ובוחרים; או מקלידים כל מייל כדי להירשם כמשתמש חדש.

| Person | Email | Use it for / למה |
|---|---|---|
| דנה – לקוחה | dana.demo@example.com | Customer: search, business page, review link, (inquiries once M-5 lands) |
| אבי – בעל מקצוע | avi.demo@example.com | Owner of "קור השרון מיזוג אוויר" in the console: reviews, review requests, verification |
| רונית – בעלת עסק בהמתנה | ronit.demo@example.com | Owner of "קשר חשמל", waiting for verification |
| צוות ProMarket – מפעיל | operator.demo@example.com | Sign in at `/operator/login` (the operator pool's stand-in, docs/26 section 9.1): verification queue, review reports, subscriptions. Not offered by the apps' "התחברות" |
| יוסי – לקוח נוסף | yossi.demo@example.com | A second customer |

Demo data: 20 fictional businesses in the Sharon (tools/database/seed-local-directory.sql), the accounts above
(tools/database/seed-local-demo-accounts.sql), and, through the API, two reviews with a reply and a report, one
verification request and one open review link (tools/local/seed-demo-activity.mjs). The open link is printed at
startup and kept in `.local/demo-state.json`; open it signed in as דנה and type phone **050-000-0103**.

Phone sign-in (M-6) is the first sign-in screen in both apps: type any Israeli mobile (a new number makes a new
account); the code is written to the `[api]` lines of the terminal as `LOCAL PHONE SIGN-IN CODE` (no WhatsApp).
The demo people above stay one tap away under "כניסה עם אימייל וסיסמה".

## 5. Without Docker / בלי Docker

Install PostgreSQL 18 (Windows installer from postgresql.org), then tell the runner its superuser:

```powershell
$env:PROMARKET_DB_MASTER_USER="postgres"; $env:PROMARKET_DB_MASTER_PASSWORD="<your password>"; pnpm dev:all
```

```bash
PROMARKET_DB_MASTER_USER=postgres PROMARKET_DB_MASTER_PASSWORD=<your password> pnpm dev:all
```

The migrator creates the `promarket` database and the three runtime roles (password `promarketlocaldev`, change it
with `PROMARKET_DB_ROLE_PASSWORD`, letters and digits only). Other settings: `PROMARKET_DB_HOST`, `PROMARKET_DB_PORT`,
`PROMARKET_DB_NAME`, `PROMARKET_NO_DOCKER=1`, `PROMARKET_API_PORT`, `PROMARKET_CLIENT_PORT` and `PROMARKET_ADMIN_PORT`
(default 5174 and 5173; the API's links follow them, and `screenshots.mjs` reads the same variables).

## 6. What is local-only / מה מקומי בלבד

- **Sign-in:** `PROMARKET_LOCAL_SIGN_IN=true` makes the API serve a stand-in for the Cognito Hosted UI at
  `/local-auth` and sign RS256 tokens itself (key in your user's local app-data folder, not the repo). The apps are
  unchanged: their `VITE_COGNITO_DOMAIN` points at `/local-auth`.
- **Pictures:** `MEDIA_LOCAL_DIRECTORY` keeps uploads in `.local/media` (served at `/local-media`). `pnpm dev:all`
  writes real trade photographs for the twenty demo businesses there (tools/local/demo-photos.mjs; credits and
  licences in tools/local/demo-photos/manifest.json); into a stack that is already up:
  `node tools/local/demo-photos.mjs`. Any other picture with no file shows a generated placeholder.
- **Daily run:** `PROMARKET_LOCAL_DAILY_RUN=true` (set by `pnpm dev:all`) maps `POST /local-dev/daily-run` on the
  API, which runs the Worker's daily `retention.daily` work (retention, privacy retention, the local picture sweep,
  review requests after won inquiries, rule R-7's pause for unanswered inquiries, the directory rebuild) and then
  `billing.daily`, in the API process, and answers the counts. Run it with:

  ```bash
  pnpm dev:daily        # the stack of pnpm dev:all must be up; PROMARKET_API_PORT if you changed the port
  ```

  The route answers only the loopback address and exists only with the switch. To see a time-based rule fire,
  backdate rows first, for example `UPDATE marketplace.inquiries SET created_at = created_at - interval '2 days'`
  (R-7 needs three inquiries past their 24 hours) or `done_at = now() - interval '8 days'` (review request), then
  run `pnpm dev:daily`.
- **Guard:** every switch above works only with `PROMARKET_ENVIRONMENT=local` outside Lambda; set anywhere else, the
  API refuses to start (`LocalDevelopmentModeTests`).
- **Worker:** not started. It is an SQS-driven Lambda (notification delivery, retention, tripwires); its daily jobs
  run on demand with `pnpm dev:daily` (above). Push delivery is not run locally; the in-app inbox shows every
  notice.
- **End-to-end tests:** `pnpm e2e --project=journeys-360 --project=journeys-1280` starts its own stack on a fresh
  database (`promarket_e2e`, other ports, `tests/e2e/.stack`) and runs the journeys of `screenshots/journeys/` at both widths; see
  tests/e2e/README.md. It leaves the stack of `pnpm dev:all` alone.
- **Screenshots:** `node tools/local/screenshots.mjs` takes the main screens at 360 and 1280 px with a local Chrome
  and flags any page wider than the screen (D15). `screenshots/journeys/` holds the full QA walk of 2026-12-25
  (customer, professional, new professional, billing, operator).

## 7. Troubleshooting / פתרון תקלות

| Symptom | Fix |
|---|---|
| `port 5432 is already allocated` (Docker) | Another PostgreSQL runs: stop it, or use it with section 5 |
| `password authentication failed for user "promarket"` | Set `PROMARKET_DB_MASTER_USER` / `PROMARKET_DB_MASTER_PASSWORD` to your server's superuser |
| An old PostgreSQL 17 Docker volume | `docker compose -f docker-compose.local.yml down -v`, or `pnpm dev:all --reset` |
| `Port 5173/5174 is in use` | Close the other `vite`; the ports are fixed because the API's links point at them |
| Signed out after a restart / every request 401 | Sign in again; if the key file was deleted the old token is not valid |
| No demo reviews / "Demo activity failed" | `pnpm dev:all --reset` re-creates the database and the activity |
| A screen says "הדף לא נמצא" | That feature is not merged yet (see docs/claude-memory/project-status.md) |
| `dotnet` build errors on the first run | `dotnet --version` must be 10.x; then run again |
