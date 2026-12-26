# Abuse protection, availability and cost control (OPS-1)

Goal: nobody can take ProMarket down, scrape it, or make it pay for traffic it did not want. Everything here stays on
a free tier (ADR-0021). What is built in code is marked **Code**; what a person must do by hand is marked **Owner**.

## 1. Cloudflare Turnstile on the forms (free) - Code, key by Owner

Protected routes (a request without a valid token is refused before any work):

| Form | Route | App |
|---|---|---|
| Phone sign-in code request | `POST /api/v1/auth/phone/start` | client-web, admin-web |
| Add a phone to an account | `POST /api/v1/me/phone` | (no screen yet; it must send the token when one is built) |
| Inquiry to a business | `POST /api/v1/me/inquiries` | client-web |
| Review | `POST /api/v1/reviews` | client-web |
| Open a business (professional sign-up) | `POST /api/v1/organizations` | admin-web |

How it works: the browser's widget (invisible; it shows itself only when Cloudflare wants a click) makes a single-use
token, the app sends it in `X-Turnstile-Token`, and the API checks it with Siteverify
(`ProMarket.Api/Abuse/Turnstile.cs`). Answers: 400 `captcha.required` (no token), 400 `captcha.failed` (rejected,
expired or reused), 503 `captcha.unavailable` (no secret configured or Cloudflare unreachable: it **fails closed**).

Local development: with no `TURNSTILE_SECRET` and no `TURNSTILE_SECRET_PARAMETER`, and not on Lambda and with
`PROMARKET_ENVIRONMENT` unset or `local`, the API skips the check and the apps send an empty token. That is the only
bypass; it is computed from the same test the local phone code sender uses, no setting can switch it on in a deployed
environment, and `AbuseGuardTests` pins it. To try the real check locally use Cloudflare's documented test keys
(site key `1x00000000000000000000AA`, secret `1x0000000000000000000000000000000AA`: always pass).

**Owner, once per environment** (the secret is never written by Claude):

1. Cloudflare dashboard > Turnstile > Add widget (free). Domains: the apps' hosts (`*.pages.dev` names or the real
   domains). Mode: Managed. Copy the site key and the secret key.
2. Secret into SSM, as a SecureString:
   `aws ssm put-parameter --name /promarket/<env>/turnstile/secretKey --type SecureString --value <secret> --profile promarket --region eu-central-1`
3. Nothing else for the API: the stack already sets `TURNSTILE_SECRET_PARAMETER` to that name and lets the API role read
   that one parameter (`lib/api/turnstile-parameters.ts`). Until the value exists the protected forms answer 503
   `captcha.unavailable`, so write it before (or with) the first deploy that serves real users.
4. Site key into each app's build: `VITE_TURNSTILE_SITE_KEY` (Cloudflare Pages project variable). It is public.
5. The apps' Content-Security-Policy must allow Cloudflare's script and frame: `script-src` and `frame-src`
   `https://challenges.cloudflare.com`. That file belongs to SEC-2 (`infrastructure/lib/web/pages-headers.ts`,
   `apps/client-web/public/_worker.js`); until it is added the widget cannot load in a deployed build.

## 2. Edge protection (Cloudflare free plan) - Owner, in the dashboard

There is no Cloudflare API token in this repository and no change is made against a real account from code. The
settings below are the runbook. Important: WAF and rate-limiting rules apply only to a **zone** (a domain on
Cloudflare), not to `*.pages.dev` names. Until the apps and the API sit behind a real domain proxied by Cloudflare
(orange cloud), rules 2.1 to 2.3 protect nothing; the in-API counters (section 4) and the gateway throttle (section 3)
still do. API Gateway's `execute-api` address is outside Cloudflare, so proxying only the apps does not protect the API;
put the API behind `api.<domain>` proxied through Cloudflare, or use the CloudFront edge (WAF with rate rules already
exists in `edge-stack.ts`, off while AWS holds CloudFront).

2.1 **Managed rules**: Security > WAF > Managed rules: the **Cloudflare Managed Ruleset** and **OWASP Core Ruleset**
(free plan: the free managed ruleset is on by default; turn on what the plan offers), sensitivity default, action Block.

2.2 **Rate limiting** (free plan allows very few rules and a short period; check the plan's limits in the dashboard).
In order of value, one rule each while the limit allows:

| # | Match (URI path) | Limit per IP | Action |
|---|---|---|---|
| 1 | `/api/v1/auth/phone/` (starts with) | 10 requests per 10 s | Block 10 s (the free plan's period) |
| 2 | `/api/v1/me/inquiries` or `/api/v1/reviews` or `/api/v1/organizations`, method POST | 10 per 10 s | Block |
| 3 | `/api/` (starts with) | 100 per 10 s | Managed challenge |

These are a coarse first wall; the exact daily and hourly limits live in the API (section 4).

2.3 **Bot Fight Mode** (Security > Bots) on. **Under Attack mode** is the panic button during a flood.

2.4 **Cache the public reads**: a Cache Rule for `GET /api/v1/public/*` honouring the origin's `Cache-Control`
(the API already sends `public, max-age=60` to `3600`), so a crawler hits Cloudflare, not Lambda and Neon.

## 3. Gateway throttles and Lambda concurrency - Code

API Gateway stage (every route: 50 requests per second, burst 100) plus per route (`config/*.ts`):

| Route | Dev / staging (rate, burst) | Production (rate, burst) |
|---|---|---|
| `GET /api/v1/public/{proxy+}` | 10, 12 | 10, 12 |
| `POST /api/v1/public/studios/{slug}/join` | 2, 4 | 2, 4 |
| `POST /api/v1/auth/phone/{proxy+}` (anonymous) | 1, 2 | 2, 5 |
| `POST /api/v1/me/inquiries`, `POST /api/v1/reviews`, `POST /api/v1/organizations` (signed in) | 2, 4 | 5, 10 |

`validateEnvironmentConfig` refuses a configuration whose anonymous bursts (reads + join + phone) reach the API's
reserved concurrency, so anonymous traffic can never take every execution. Behind CloudFront (Function URL) the stage
throttle is not on the path; there the reserved concurrency and the WAF rate rules are the cut-off.

Reserved concurrency review (2026-12-25): dev API 20 + worker 5, production API 50 + worker 20, against an account quota
of 40 in development (raised from 10) and 1,000 in a normal account. A function may reserve only what leaves 10
unreserved. The API opens at most 5 Neon connections per execution (`MaxPoolSize = 5`), so 20 executions are at most 100
connections and 50 are at most 250, both far below the pooled endpoint's client limit (Neon pooler: 10,000), and Neon's
compute connection limit sits behind the pooler. When the API is at its reserved limit callers get 503 and nothing
else is affected; the worker's 5 (20) executions cannot starve the API. No change was needed; raise production only with
a quota check and a Neon plan check (ADR-0022).

## 4. Phone sign-in and message cost guard - Code

A code is a WhatsApp message somebody pays for (about $0.0053 each, docs/56 section 3.3), so the guard is enforced
before the sender, and applies with or without a real provider. In `SmsPumpingGuard` (all configuration under
`PhoneSignIn:`; defaults in `PhoneSignInSettings`):

| Rule | Default | Answer |
|---|---|---|
| Israeli mobile numbers only (libphonenumber, mobile type) | - | 400 `phone.invalid` |
| Codes per number per hour (existing) | 5 | 429 `rate_limited` |
| Codes per address per hour (existing) | 20 | 429 `rate_limited` |
| Codes per number per UTC day (`SendsPerPhonePerDay`) | 10 | 429 `rate_limited`, `Retry-After` to 00:00 UTC |
| Codes per address per UTC day (`SendsPerIpPerDay`) | 40 | 429 `rate_limited` |
| **Daily send budget for everyone** (`DailySendBudget`), the kill switch | 500 | 503 `phone_sign_in.budget_exhausted` until 00:00 UTC; one `SMS_BUDGET_EXHAUSTED` warning in the log |
| Manual kill switch `PhoneSignIn:SendsDisabled=true` | off | 503 `phone_sign_in.unavailable` |

A refused try counts, so a number or an address cannot be hammered just under a cap. Only tries that passed the
per-number and per-address caps use the day's budget, so one address cannot spend it alone; a botnet of many addresses
can, which stops sign-in for the rest of the day (a day of sign-ins lost, not a bill). Budget at the default: 500 x
$0.0053 is about $2.65 a day at most. To stop all sends at once set `PhoneSignIn__SendsDisabled=true` on the API
function (environment variable) and redeploy or update the configuration.

Daily counters live in `identity.rate_counters` (SHA-256 keys, no number or address stored): no new table or resource.

## 5. Alarms and budgets

Existing and unchanged: an AWS Budget of US$1 with an alert at the first cent and one at a forecast above the budget,
and Cost Anomaly Detection at US$1 (`account-baseline-stack.ts`, ADR-0021); both mail `cost.alertEmail` from the
environment config. Making that address come from an SSM parameter was **not** done: a CloudFormation budget
subscriber is a literal address, and a dynamic reference would fail the deploy until the parameter exists.

Production's ten free alarms (ADR-0012) already cover the signals asked for: `cloudfront-5xx-rate` (API 5xx at the
edge), `lambda-errors`, `lambda-throttles`, `api-duration-p99`, `work-dlq-messages`, `work-oldest-message-age`,
`neon-free-limit`, SES bounce and complaint, `canary-failure`. The missing signal, **sign-in failure spikes**, is now a
free custom metric `ProMarket/Abuse` `PhoneSignInRefused` (two metric filters on the API's log: code checks refused,
code requests answered 503, which includes the budget running out) shown on the dashboard.

**Needs the owner's approval before it is switched on:** an alarm on that metric would be the **eleventh** alarm,
**US$0.10 a month** (the first ten are free). It is built and tested but off: set
`observability.signInAbuseAlarmEnabled: true` in the environment's config to create `<env>-sign-in-abuse`
(threshold 50 in five minutes, mails the alarm topic). Raising the custom metric count is free up to ten.

## 6. Directory and business pages hold no phone numbers - Code

By design (docs/51 rule R-6, docs/52, docs/54) a business's phone is never published: customers reach a business by an
inquiry, and the business sees the customer's phone only after that. There is therefore nothing to reveal, and no
reveal endpoint was built. `AbuseGuardTests.PublicDirectoryAndBusinessAnswers_HoldNoPhoneOrEmailProperty` fails the
build if any public directory, business, picture or review type gets a phone, mobile, WhatsApp or email property; the
SEO worker's JSON-LD test (`apps/client-web/src/seo-worker.test.js`) already pins "no personal data". If the product
ever publishes a business phone, it must be an on-demand, per-address-limited reveal endpoint behind Turnstile, never a
field of a list or of the page; decide that with the owner first.
