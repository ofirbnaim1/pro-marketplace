# ProMarket security: what was done and where

The one place that says how ProMarket is protected, which reviews were done, what they found, what was fixed and what
is still open. Updated 2026-12-25 (branch `fix/sec-3-followups`). Keep it current: a PR that adds or changes a control,
fixes a finding or opens one updates this file in the same PR.

Details live in the documents linked from each row; this file names them and says where the code is. How to report a
vulnerability and the testing rules are in [`SECURITY.md`](../../SECURITY.md). Nothing here is deployed yet: no
ProMarket environment exists (docs/58 task E-1), so every control below is in code and tests, and the deployed parts
(Cognito, API Gateway, SSM, IAM) are in the CDK stacks under `infrastructure/`.

## 1. Threat model in short

**What we protect**

| Asset | Where it lives | Why it matters |
|---|---|---|
| Customers' phone numbers | `identity.user_accounts.phone_e164` (verified sign-in phone); review links keep only a peppered HMAC and the last 4 digits | Contact data; a leak lets businesses or spammers reach customers outside the product |
| Inquiries and chats | `marketplace.inquiries`, `marketplace.inquiry_messages`, chat pictures in the media bucket | Private conversations, addresses, neighbourhoods, times at home |
| Business registration and licence numbers | `marketplace.businesses.*_enc` (AES-GCM, key in SSM) | Identity documents of the professional; verification evidence |
| Payments and subscriptions | `billing.*`; the payment provider holds card data (we never see it) | A free paid plan, or charging the wrong business |
| Review integrity | `marketplace.reviews`, `review_requests` | Trust is the product (docs/55): fake or bought reviews, or a business silencing bad ones |
| Accounts and sessions | Cognito pools, phone sign-in codes and tokens, the apps' `localStorage` | Taking over a customer, a business owner or an operator |
| Secrets | SSM Parameter Store `/promarket/<env>/...` | Database passwords, data keys, the phone sign-in key, the review phone pepper, WhatsApp token |

**Who might attack**

| Actor | Can | Main controls |
|---|---|---|
| Anonymous visitor, scraper, bot | Read public pages, call anonymous routes, ask for codes | Public answers carry no personal data; per-address limits; gateway throttles; WAF at the edge in production |
| Signed-in customer | Use their own account routes | Customer-side isolation (`customer_account_id = caller`), rate limits, R-4 for reviews |
| Competing or dishonest business | Own a tenant, send review links, reply, report | RLS and route filters per tenant; one reply, no edit or delete of reviews; reviews only from the phone the link went to |
| Staff or admin of a business | Act inside that business within their role | Permissions per route (`RequirePermission`), step-up for sensitive actions, audit |
| ProMarket operator | Moderation, verification, subscriptions | Own Cognito pool and authorizer (ADR-0023), operator routes only, audited |
| Someone with a copy of the database | Read rows offline | Codes and tokens stored as hashes; phone hashes peppered with a server secret; verification numbers encrypted; no secrets in the database |
| Forger of payment webhooks | POST to the webhook route | Provider signature checked; the fake provider refused outside local/dev/test |

Trust boundaries: browser to API (tokens in headers, never cookies or URLs), API to PostgreSQL (two runtime roles,
RLS), API and worker to AWS (IAM per function), apps to Cloudflare Pages (static, CSP).

## 2. Controls in the product

| Area | What is in place | Where |
|---|---|---|
| Identity: email sign-in | Cognito customer pool (Hosted UI or our own screen, docs/36); tokens validated in the API (issuer, JWKS, RS256 only, lifetime, `token_use=access`, `client_id` allow-list); a disabled account is refused on every request | `backend/ProMarket.Api/DependencyInjection/CognitoAuthentication.cs`, docs/09, docs/26 |
| Identity: phone sign-in | Six-digit code by WhatsApp (local: in the API log); only HMAC of the code kept; 5 tries per code; 1 code a minute; **5 codes an hour and 10 a day per phone; 15 wrong tries a day per phone**; 20 codes and 60 checks an hour per address; 240 refreshes an hour per address; no enumeration (same answer for known and unknown phones); audit without the phone or code | `Modules/Identity/PhoneSignIn/*`, docs/56 sections 3.1 to 3.4 |
| Operators | Separate Cognito pool and authorizer; operator policy accepts only that pool; registered by `sub` (403 `operator.not_registered` otherwise). The console's `/operator` screens sign in with that pool at `/operator/login`, in a session of their own (15-minute tokens, 12-hour session, MFA required outside dev, expiry back to sign-in); admin-web's console client never sends its token to `/api/v1/platform/*` and the operator client sends its token nowhere else; locally the operator's client is accepted only on the operator scheme (OPS-1) | ADR-0023, `api-stack.ts`, `apps/admin-web/src/auth/operator/`, `ApiProvider.tsx`, `LocalSignIn.cs`, docs/26 section 9.1 |
| Step-up | Sensitive actions need a sign-in within ten minutes (`auth.step_up_required`): role changes, ownership transfer, account deletion, both data exports. The apps send a password session back through Cognito and a phone session to a new code | `backend/ProMarket.Api/Tenancy/StepUp.cs`, `apps/*/src/auth/reauthenticate.ts` |
| Tenant isolation | Every tenant table has `organization_id`, RLS on `app.organization_id` with `WITH CHECK`; tenant routes take the tenant from the route and check membership (`TenantRouteFilter`); services filter by `organization_id` as well | docs/04, docs/26, `UnitOfWork`, SEC-1 F-1 |
| Public surface | Anonymous routes are the marketplace's reads under `/api/v1/public/*` (trades, cities, directory, business pages, reviews, review-link preview), health, phone sign-in and billing webhooks. Tempo's public studio routes (`/api/v1/public/studios/{slug}`: page, join, share links, brand, manifest, icons, cover) and the share-link and public-page settings are gone (docs/57 SR-7b, migration 0162); `/s/<slug>` answers 301 to `/p/<slug>` from the Pages worker | `ArchitectureTests`, `RouteGroups.cs`, `apps/client-web/public/_worker.js` |
| Customer-side isolation | Customer routes (`/me/inquiries/*`) resolve the inquiry with `customer_account_id = caller` first; another customer's id answers 404 | `InquiryService`, SEC-1 F-1, SEC-2 IDOR checks |
| Permissions | `RequirePermission` on every tenant route, fallback policy requires an authenticated caller everywhere else; anonymous routes are explicit and listed in `ArchitectureTests` | docs/27, `RouteGroups.cs` |
| Route authorization at the gateway | Anonymous routes (health, public reads and POSTs, phone sign-in, billing and WhatsApp webhooks) have their own route keys without an authorizer; account routes keep the customer pool's JWT authorizer, or none where phone sign-in is on (`featureFlags.enablePhoneSignIn`), because the API validates both issuers itself; operator routes keep theirs | `infrastructure/lib/api/api-stack.ts`, docs/56 section 3.7 (SEC-2 F-9) |
| WhatsApp notifications (M-7) | Off by default (`WHATSAPP_NOTIFICATIONS`); templates only to an account that opted in for the phone it verified, consent stored with time, source and wording version plus an append-only history; "STOP"/"הסר" withdraws; caps per recipient (5/h, 20/day) and per platform (300/day); at most once (an unknown outcome is never resent); no number or words in logs, audit or `whatsapp_messages`; the local sender refuses deployed environments | `Modules/Notifications/*WhatsApp*`, migration 0163, docs/56 section 2.1 |
| WhatsApp webhook | Anonymous route keys at the gateway (`GET/POST /api/v1/webhooks/whatsapp`, like the billing webhooks); the API checks `X-Hub-Signature-256` (HMAC-SHA256 of the raw body under the app secret, constant time) and the verify token, both SSM SecureStrings; 404 without them; 256 KB cap; statuses only move forward, so a replay changes nothing; the body is never stored | `WhatsAppWebhooks.cs`, `WhatsAppEndpoints.cs`, `api-stack.ts`, docs/56 section 2.1 |
| Review anti-fraud | Reviews only through single-use links (32 random bytes in the URL fragment, stored hashed, 30 days); **phone links only for the account whose verified phone the link went to** where phone sign-in works (R-4, decided 2026-12-25); a typed number another account verified is refused; 10 writes per link and 30 per address an hour; one review per customer and business per 90 days; the team can't review its own business; the business replies once and can't edit or delete; reports and operator moderation | `ReviewService.cs`, `ReviewTrustRegistration.cs`, docs/55 section 8 |
| Review phone hashes | HMAC-SHA256 under a server pepper (SSM `/promarket/<env>/review-phone-pepper`) over the business and the number; development value only in local runs and tests; 503 without it | `ReviewPhonePepper.cs`, docs/55 section 8 (SEC-1 F-7) |
| Verification numbers | AES-GCM with a versioned key from SSM; masked in the console; opening a case is audited | `VerificationCipher.cs`, docs/55 section 8 |
| Media upload pipeline | Presigned POST with size range and exact content type; finalize accepts JPEG, PNG, WebP by magic bytes, caps 12 MP, re-encodes to WebP (drops EXIF and GPS); links presigned 6 hours under the tenant's prefix | docs/15, `ImageProcessor`, SEC-1, SEC-2 uploads |
| Chat photos (INQ-2) | Same pipeline, purpose `inquiry_photo`, owned by the inquiry inside the business's tenant; only the inquiry routes start and finalize them (not `/media/uploads`), for the inquiry's own customer (row-level security on `customer_account_id`) or a member with `inquiries.manage`; a photo is sent once, by its uploader, to its inquiry (unique index); 5 a send, 30 per side per inquiry, 20 uploads an hour per uploader; URLs only in that inquiry's responses and exports; unsent uploads released after a day, the customer's photos erased with the account | docs/56 section 1.2, `InquiryPhotoService`, migration 0161, `InquiryPhotosAndR7FlowTests` |
| XSS and browser surface | React text rendering, no raw HTML sinks (`no-raw-html` test); CSP `script-src 'self'`, `X-Frame-Options: DENY`, `frame-ancestors 'none'`, COOP, `nosniff`, HSTS, Permissions-Policy with no camera, in both apps | `infrastructure/lib/web/pages-headers.ts`, `apps/*/vite.config.ts`, SEC-2 F-2 |
| SEO worker | Escapes every value, JSON-LD with `<`, `>`, `&`, U+2028/9 escaped, slug-shaped paths only, own CSP | `apps/client-web/public/_worker.js` |
| API headers | `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `default-src 'none'` CSP, HSTS on https, no `Server` header, `no-store` by default | `SecurityHeadersMiddleware`, `NoStoreByDefaultMiddleware` (SEC-2 F-1, SEC-1 F-6) |
| CORS | Exact origins per environment, no credentials, no wildcard; config validation refuses `*` and (outside dev) http or localhost | `api-stack.ts`, `environment-config.ts` |
| Rate limits | Per address and per account in the database (`identity.rate_counters`, hashes only): public reads 120 a minute; inquiries, messages, reviews, reports, joins, links, phone sign-in as above; three businesses per account; gateway throttles per route (`publicThrottle.reads/join/signIn`); the apps' error reports (`POST /public/client-errors`, PERF-1) 30 an hour per address | `ClientRateLimiter.cs`, `PublicRateLimitFilter.cs`, `environment-config.ts` |
| Payments | Provider adapter; the fake provider (anonymous "paid" page) refuses to start outside `local`, `dev`, `test`; webhooks signed and kept in an inbox | `Modules/Billing/Providers/*` (SEC-1 F-2), docs/53 section 8 |
| Local-development switches | Local sign-in, local media folder, local phone sign-in and code sender, local daily run (`PROMARKET_LOCAL_DAILY_RUN`, loopback only), fake payments, demo seeds: each refuses to start on Lambda or with another environment name | `LocalDevelopmentMode.cs`, `PhoneSignInRegistration.cs`, `seed-local-*.sql` guard |
| Secrets | None in the repository; SSM SecureStrings written by a person; the API reads only named parameters (database passwords, VAPID public key, support contact, health key versions, review phone pepper); gitleaks in CI | CLAUDE.md hard rules, `api-stack.ts`, `.github/workflows/*` |
| IAM | Least privilege per function; the only `*` resources are `cloudwatch:PutMetricData` (namespace condition) and `s3:PutAccountPublicAccessBlock`; cdk-nag and IAM wildcard tests | `infrastructure/test/unit/iam-wildcard.test.ts`, `cdk-nag.test.ts`, `security-baseline.test.ts` |
| Logging and audit without personal data | Request logs carry path, status and time only (no query strings); the status the caller got (SEC-2 F-4); audit events never carry message or review text, phones or emails; the request line's business events (`Event`, `Outcome`, `ProblemCode`, PERF-1) carry the endpoint's flow, the status and a fixed code only; the apps' error reports are scrubbed (emails, long numbers, tokens, query strings), logged once and never stored | `Program.cs`, `AuditWriter`, SEC-1 F-1, `MarketEvents.cs`, `ClientErrorEndpoints.cs` |
| Privacy | Customer export (`GET /me/export`, button "ייצוא המידע שלי") and business export (`GET /organizations/{id}/business/export`, owners, button "ייצוא נתוני העסק"), both step-up and audited; `DELETE /me` erases the customer's messages and inquiry text; retention: chats 24 months after last activity, unused review links 30 days after expiry, used links redacted after 180 days, phone codes after a day | docs/legal/data-inventory.md, `PrivacyRetentionJob`, PRIV-1 |
| Cost and availability | $0 fixed cost guard; reserved concurrency; anonymous bursts kept below it by config validation | `fixed-cost-guard.test.ts`, `environment-config.ts` |

## 3. Reviews done

| Review | Date | Scope | Document |
|---|---|---|---|
| SEC-1 code review of the marketplace | 2026-12-25 | Everything ProMarket added on top of the platform core | [review-2026-12.md](review-2026-12.md) |
| SEC-2 dynamic test (DAST) of the local stack | 2026-12-25 | OWASP ZAP baseline and authenticated active scan, 81 scripted hand checks | [dast-2026-12.md](dast-2026-12.md) |
| SEC-3 follow-ups | 2026-12-25 | The open findings of SEC-1 and SEC-2 the owner decided to fix now | this file, branch `fix/sec-3-followups` |
| Tempo production review (#541), **historical** | 2026-11-01 | The inherited platform core, in the Tempo repository, before the copy | [review-2026-11.md](review-2026-11.md) |

### SEC-1 findings ([review-2026-12.md](review-2026-12.md))

| ID | Severity | Finding | Status |
|---|---|---|---|
| SEC-1 F-1 | — | Tenant and customer isolation | Checked and clean |
| SEC-1 F-2 | Medium | The fake payment provider was accepted in staging and production | Fixed (SEC-1) |
| SEC-1 F-3 | Medium | A forwarded review link opened for any account that typed the number | Fixed (SEC-1) |
| SEC-1 F-4 | Medium | Reviews accepted a typed, unverified phone (rule R-4) | **Decided by the owner and fixed (SEC-3, 2026-12-25):** verified phone only wherever phone sign-in works; the typed fallback stays only where phone sign-in answers 503, until it is deployed |
| SEC-1 F-5 | Low | No daily ceiling on sign-in codes per phone | **Fixed (SEC-3):** 10 codes and 15 wrong tries a day per phone (`phone_sign_in.daily_limit`) |
| SEC-1 F-6 | Low | API answers had no `nosniff` | Fixed (SEC-1) |
| SEC-1 F-7 | Low | Review phone hashes keyed by the (non-secret) business id | **Fixed (SEC-3):** keyed by an SSM pepper; parameter to be written in E-1 |
| SEC-1 F-8 | Low | Local phone refresh tokens not revocable | Accepted, local only; the Cognito phone pool must revoke on disable (open item O-3) |
| SEC-1 F-9 | Low | The local phone switch accepts an unset environment name outside Lambda | Accepted (every deployed process runs on Lambda with a name) |

### SEC-2 findings ([dast-2026-12.md](dast-2026-12.md))

| ID | Severity | Finding | Status |
|---|---|---|---|
| SEC-2 F-1 | Low | The API sent no browser hardening headers | Fixed (SEC-2) |
| SEC-2 F-2 | Low | Apps' framing header disagreed with the CSP; camera allowed | Fixed (SEC-2) |
| SEC-2 F-3 | Low | The local sign-in page had no CSP | Fixed (SEC-2) |
| SEC-2 F-4 | Low | Request logs reported a domain rule's 4xx as 500 | Fixed (SEC-2) |
| SEC-2 F-5 | Low | No repeatable DAST | Fixed (SEC-2): the two scripts below |
| SEC-2 F-6 | Info | `GET /openapi/v1.json` answered 500 | **Fixed (SEC-3):** a request record's `JsonElement = default` broke the schema exporter; `OpenApiDocumentTests` |
| SEC-2 F-7 | Info | Malformed JSON gets an empty 400 | Left as is (nothing leaks) |
| SEC-2 F-8 | Info | One request hung 200 s under machine overload | Watch on the first deployed environment |
| SEC-2 F-9 | Medium | API Gateway's JWT authorizer sat in front of the anonymous and phone sign-in routes | **Fixed in code (SEC-3):** explicit anonymous routes, account routes open to phone tokens when `enablePhoneSignIn`; nothing deployed |

Also in SEC-3: the phone screens' example number `050-1234567` is in an unassigned range, so validation refused it; the
examples are now `050-2345678` (a 400 `phone.invalid` was already logged as 400 since SEC-2 F-4).

### The inherited Tempo review (historical)

[review-2026-11.md](review-2026-11.md) reviewed Tempo's `main` on 2026-11-01. ProMarket's code was copied from Tempo on
2026-12-24 with the fixes merged by then, so that document describes our platform core as it was, with Tempo's issue
numbers (which do not exist in this repository). Spot checks on 2026-12-25: SR-6 (the deploy job's `id-token` is per
job), SR-10 (RLS on the identity tables in `0001_baseline.sql`) and SR-12 (NuGet locked mode in CI) are in place. The
rest of its open list was not re-verified for ProMarket (open item O-6).

## 4. How to re-run the checks

| Check | Command | Notes |
|---|---|---|
| Scripted hand checks (IDOR, JWT, rate limits, redirects, uploads, errors) | `node tools/security/dast-checks.mjs` | Against `pnpm dev:all`; about a minute; exit 1 on a failed check |
| OWASP ZAP passive baseline | `ZAP_HOME=/path/to/ZAP node tools/security/zap-baseline.mjs` | Local hosts only; reports in `.local/security/` |
| ZAP authenticated active scan | `ZAP_HOME=/path/to/ZAP node tools/security/zap-baseline.mjs --active` | About 15 minutes |
| End-to-end journeys (customer, reviews and moderation, new professional, at 360 and 1280 px) | `pnpm --filter @promarket/e2e exec playwright test --project journeys-360 --project journeys-1280` | Own database `promarket_e2e`; see `tests/e2e` |
| Accessibility (axe, keyboard, reflow) | `E2E_CHROME=/path/to/chrome pnpm --filter @promarket/e2e exec playwright test --project a11y` | Against `pnpm dev:all` |
| Unit and integration tests | `dotnet test tests/ProMarket.UnitTests`; `PROMARKET_TEST_POSTGRES=... dotnet test tests/ProMarket.IntegrationTests -- xUnit.ParallelizeTestCollections=false` | Security-relevant classes: `SecurityHeaderTests`, `OpenApiDocumentTests`, `ReviewTrustRegistrationTests`, `ReviewFlowTests`, `PhoneSignInFlowTests`, `PublicThreatTests`, `PrivacyFlowTests` |
| Infrastructure | `pnpm --filter @promarket/infrastructure test` | `api-gateway`, `security-baseline`, `iam-wildcard`, `cdk-nag`, `fixed-cost-guard` |
| Code review checklist | `.claude/agents/security-reviewer.md` | Used for SEC-1 |

Never run a scanner against a deployed environment (`SECURITY.md`).

## 5. Open items

| ID | Severity | Item | Needs | Link |
|---|---|---|---|---|
| O-1 | Medium (before launch) | Write the SSM SecureStrings a person must create: `/promarket/<env>/review-phone-pepper`, the phone sign-in key (`PHONE_SIGN_IN_KEY_PARAMETER`), the verification data key; without them phone links, phone sign-in and verification answer 503 | Task E-1 (a person, never Claude) | docs/55 section 8, docs/56 section 3.2 |
| O-2 | Medium (before phone sign-in goes live) | Build the Cognito phone pool and `CognitoPhoneSessionIssuer`, then set `featureFlags.enablePhoneSignIn` so phone tokens reach the account routes; until then deployed environments keep the typed-phone fallback for reviews (R-4) | Owner: E-1 and the WhatsApp cost D-5 | docs/56 sections 3.5 and 3.7 |
| O-3 | Low | Phone refresh tokens must be revocable and refused for a disabled account (SEC-1 F-8); local only today | Part of O-2 | review-2026-12.md F-8 |
| O-4 | Low | Chat photos deleted by retention (24 months) or released unsent after a day keep their S3 objects until a sweep with delete permission exists; the rows are marked deleted and no URL is issued for them, and erasure deletes the customer's objects at once (INQ-2) | Task (IAM change: the Worker deletes `media/*`; owner approval) | docs/legal/data-inventory.md section 3 |
| O-5 | Info | Watch for slow requests under load on the first deployed environment (SEC-2 F-8) | E-1 | dast-2026-12.md F-8 |
| O-6 | Unknown | Re-verify the inherited Tempo open findings for ProMarket (deploy workflow secrets SR-7, supply chain SR-30 to SR-32, RLS SR-15 and SR-16, member sign-in protection SR-11, operator MFA SR-23, OIDC SR-24 and SR-25) | A short review task | review-2026-11.md section 12 |
| O-7 | Low | Before the first deployment: an edge per-IP rate rule for production (inherited SR-8 note) and a DAST pass against a production-like stage (not a shared environment) | E-1 | review-2026-11.md |
| O-9 | Medium (before WhatsApp goes live) | Write `/promarket/<env>/whatsapp/app-secret` and `/promarket/<env>/whatsapp/webhook-verify-token`, give the API and worker read access by name, register the webhook at Meta; until then the webhook answers 404 and nothing is sent | Owner: D-5 approval, then a person (never Claude) | docs/56 section 2.1 |
| O-8 | — | The accessibility statement's coordinator details are placeholders (owner fills them later) | Owner | `/accessibility` in both apps |

When an item closes, move it into the findings tables above with its fix, and delete its row here.
