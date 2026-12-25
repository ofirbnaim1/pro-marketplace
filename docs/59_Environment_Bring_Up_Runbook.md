# Environment Bring-Up Runbook (task E-1)

> **Status:** Draft, 2026-12-25. Ordered checklist for opening ProMarket's own development environment. Everything
> that needs no account is already done in the repo (see section 8); this document is what a human does with the
> accounts. Rules that apply throughout: no secret in the repo, a human writes every secret (CLAUDE.md), $0 recurring
> cost until revenue (ADR-0021).

## 1. Decisions that block E-1

| #   | Decision                                                                                         | Why it blocks                                                                                                                                                                                                                                                                                                                                                        | Who                 |
| --- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| D-1 | Final product name and domain                                                                    | The Cloudflare Pages project names, the Cognito domain prefix and the passkey relying party (customers register passkeys against the customer app's host; changing it later makes everyone register again) come from the name. A custom domain itself is not needed to start: dev runs on `*.pages.dev` and the `execute-api` URL                                    | Owner               |
| E-A | AWS account layout: one new account for dev, in a new or an existing AWS Organization            | ADR-0014 wants one account per environment; `ProMarketDev` is account-scoped (state, budgets, Cognito domains)                                                                                                                                                                                                                                                       | Owner               |
| E-B | Who owns the Cloudflare account and the Neon organization (a business email, not a personal one) | Both are hard to transfer later                                                                                                                                                                                                                                                                                                                                      | Owner               |
| E-C | The inbox for budget and anomaly alerts (`cost.alertEmail`)                                      | Required by the config validator                                                                                                                                                                                                                                                                                                                                     | Owner               |
| E-D | Operator sign-in in `admin-web` (`/operator/*`)                                                  | The operator pool and its app client exist, but their only client (`platform-admin-web`) has localhost callbacks, and the admin-web code signs in with one Cognito app client. Decide: a second operator app client with admin-web callbacks plus app code, or keep operators on the token script (`tools/scripts/operator-token.mjs`) for the pilot. Open since M-8 | Owner and developer |

Not blocking E-1, but they gate the paid rows of section 7: D-4 (payment provider), D-5 (WhatsApp cost) and the
Cognito phone pool of docs/56 section 3.5.

## 2. Accounts to open, in this order

Do each step yourself, in the console or with the account owner's credentials. Claude does not open accounts.

1. **AWS account** (eu-central-1 only, ADR-0014). Create an administrator user or SSO access for yourself, turn on
   MFA, and do not create access keys. Then in Billing: enable "IAM user and role access to billing", create no other
   budget (the stack makes the $1 budget).
2. **Neon project** `promarket-dev` in AWS Frankfurt (eu-central-1), Free plan (ADR-0022). Note the project id and the
   pooled host of the production branch (`ep-...-pooler....neon.tech`). Create a Neon API key that can read the
   project (used by the usage check).
3. **Cloudflare account** and two Pages projects, created by the first deploy or by hand with a Direct Upload: the
   professional console (`apps/admin-web`) and the customer app (`apps/client-web`). Free plan. Create an API token
   limited to "Cloudflare Pages: Edit" and note the account id.
4. **GitHub**: the repository exists. Read its ids (section 3). No AWS keys are stored in GitHub: the deploy role is
   assumed through OIDC (step 4 of section 5). Two repository secrets are needed for Pages only:
   `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Without them the web job logs a warning and publishes nothing.

## 3. Values to fill in `infrastructure/config/development.ts`

Every placeholder is marked `E-1` in the file. `cdk synth` fails on a malformed value (the validator is in
`environment-config.ts`), so a typo is found before any deploy.

| Field                                                            | Placeholder now                                                                       | Where the real value comes from                                                                                                                                                                                  |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `accountId`                                                      | `111111111111`                                                                        | AWS console, top right, or `aws sts get-caller-identity`                                                                                                                                                         |
| `neon.projectId`                                                 | `promarket-dev-placeholder`                                                           | Neon console, project settings                                                                                                                                                                                   |
| `neon.pooledHost`                                                | `ep-placeholder-pooler.eu-central-1.aws.neon.tech`                                    | Neon console, Connect, "Pooled connection" host of the production branch                                                                                                                                         |
| `neon.databaseName`                                              | `neondb`                                                                              | Neon console, Databases (the default is `neondb`)                                                                                                                                                                |
| `cost.alertEmail`                                                | `alerts@example.com`                                                                  | Decision E-C                                                                                                                                                                                                     |
| `cost.existingAnomalyMonitorArn`                                 | a made-up ARN                                                                         | Delete the line for a brand-new account. Keep it only if AWS already created `Default-Services-Monitor` there (Cost Explorer enabled): an account holds one such monitor. `aws ce get-anomaly-monitors` lists it |
| `github.owner`, `repo`                                           | `ofirbnaim1`, `pro-marketplace`                                                       | Real, unless the repository moves                                                                                                                                                                                |
| `github.ownerId`, `repoId`                                       | the current repository's ids                                                          | `gh api repos/<owner>/<repo>/actions/oidc/customization/sub` and `gh api repos/<owner>/<repo> --jq '.id, .owner.id'`. The OIDC subject pins them, so a wrong id means the deploy role can never be assumed       |
| `corsAllowedOrigins`, `cognitoCallbackUrls`, `cognitoLogoutUrls` | `promarket-console-placeholder.pages.dev`, `promarket-customer-placeholder.pages.dev` | The Pages project names from decision D-1. Console first (`adminWeb`), customer app second (`clientWeb`). Keep the localhost entries in dev. `platformAdminWeb` stays localhost until E-D                        |
| `passkeyRelyingPartyId`                                          | `promarket-customer-placeholder.pages.dev`                                            | The customer app's host, one of its callback hosts                                                                                                                                                               |
| `featureFlags.enableSignUpAllowList`                             | `true`                                                                                | Keep on in dev while the repository is public: only addresses in the SSM allow list can self sign up (section 4)                                                                                                 |
| `operatorMfa`                                                    | `optional`                                                                            | Keep `optional` for dev only; production must be `required`                                                                                                                                                      |

Also edit, in the same pull request (they hold the same names):

| File                                       | Fields                                                                                                                                                             |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `.github/workflows/deploy-development.yml` | `AWS_DEPLOY_ROLE_ARN` (account id), `COGNITO_DOMAIN` (`https://promarket-dev-<account id>.auth.eu-central-1.amazoncognito.com`), `ADMIN_PROJECT`, `CLIENT_PROJECT` |
| `infrastructure/test/unit/*.test.ts`       | Tests that assert the placeholder hosts (`api-gateway`, `identity`, `environment-config`)                                                                          |

`staging.ts` and `production.ts` stay on `000000000000` until those environments are opened.

## 4. SSM parameters a human writes

All live in `eu-central-1` under `/promarket/dev/`. The stacks only name them (grants by name, no deploy-time lookup),
so a deploy never waits for a parameter, but the feature that reads it stays off or answers 503 until it exists.
SecureStrings use the account's default `aws/ssm` key (free; never create a customer-managed key). Write them with
the AWS CLI profile of the new account. Never paste a value into a chat, a file in the repo or a command echoed to a
shared log.

| Path                                                                                          | Type                 | Needed for                                                                                                                                                                                 | Written by                                                                                        |
| --------------------------------------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `db/neon-connection-string`                                                                   | SecureString         | Migrator: Neon owner role URL on the **direct** endpoint (no `-pooler`). Required before the first migration                                                                               | Human, from Neon                                                                                  |
| `db/app-password`                                                                             | SecureString         | API role `promarket_app`; letters and digits only                                                                                                                                          | Human, random                                                                                     |
| `db/platform-password`                                                                        | SecureString         | API and worker role `promarket_platform` (operator routes, daily jobs)                                                                                                                     | Human, random                                                                                     |
| `db/migrator-password`                                                                        | SecureString         | Role `promarket_migrator`                                                                                                                                                                  | Human, random                                                                                     |
| `neon/api-key`                                                                                | SecureString         | Usage check every six hours; without it that function errors                                                                                                                               | Human, from Neon                                                                                  |
| `push/vapid-public-key`, `push/vapid-private-key`                                             | String, SecureString | Web push (notifications). Until written, pushes are skipped                                                                                                                                | `node tools/scripts/vapid-keys.mjs`                                                               |
| `verification/data-key/1`                                                                     | SecureString         | Encrypts the verification numbers professionals enter (reviews, docs/55). Until written, saving a number answers `verification.key_unavailable`                                            | `node tools/scripts/ssm-random-key.mjs --kind verification --environment dev --profile <profile>` |
| `phone-sign-in/key`                                                                           | SecureString         | Binds phone sign-in codes to their challenge (docs/56). Needed only when phone sign-in is switched on                                                                                      | `node tools/scripts/ssm-random-key.mjs --kind phone --environment dev --profile <profile>`        |
| `support/contact`                                                                             | String               | The console's help contact (an email or an https link). Optional: absent means none is shown                                                                                               | Human, `aws ssm put-parameter --type String`                                                      |
| `identity/sign-up-allow-list`                                                                 | String               | Dev only: addresses or `@domain` entries (comma or newline separated) allowed to self sign up. Without it nobody can sign up                                                               | Human                                                                                             |
| `smoke-test/email`, `smoke-test/password`                                                     | String, SecureString | The deploy smoke test and the dev canary sign in as this one customer-pool user (create the user with `aws cognito-idp admin-create-user` and a permanent password after the first deploy) | Human                                                                                             |
| `whatsapp/access-token` (name is the `WHATSAPP_ACCESS_TOKEN_PARAMETER` value, free to choose) | SecureString         | Only with D-5 approved and `PHONE_CODE_SENDER=whatsapp`                                                                                                                                    | Human, later                                                                                      |

Written by the system, not by a human: `/promarket/dev/canary/*` (the canary's state). Do not create these.

Both scripts print only the path, never the value, and refuse to overwrite. Dry run first:
`node tools/scripts/ssm-random-key.mjs --kind verification --dry-run`.

Environment variables the API and the worker read that the stack deliberately does **not** set (the code's defaults
are the safe, off state): `PHONE_CODE_SENDER` (unset means phone sign-in off), `WHATSAPP_*`,
`PROMARKET_PAYMENT_PROVIDER` (dev defaults to the fake provider, any other environment to manual payments),
`PROMARKET_REQUIRE_OWNER_MFA`, `PROMARKET_STUDIO_REMOVAL_MIN_DAYS`. `PROMARKET_LOCAL_*` and `MEDIA_LOCAL_DIRECTORY`
must never be set in a deployed environment (the API refuses to start if they are).

## 5. Bootstrap and first deploy

Run from `infrastructure/` unless noted. Nothing here is run by Claude.

1. Fill section 3, `pnpm install`, `pnpm build`, `pnpm test`, `npx cdk synth` (offline; all must pass).
2. SSO profile for the new account: `aws configure sso --profile promarket`, `aws sso login --profile promarket`,
   `aws sts get-caller-identity` shows the new account id.
3. One-time bootstrap (administrator): `npx cdk bootstrap aws://<account id>/eu-central-1 --bootstrap-kms-key-id AWS_MANAGED_KEY`,
   then the zero-cost lifecycle rule on the assets bucket (the command is in `infrastructure/README.md`, "GitHub OIDC
   setup", step 2). Check `aws iam list-open-id-connect-providers` first: a new account has none.
4. Deploy the OIDC role by hand once: `npx cdk deploy 'ProMarketDev/GitHubOidc'`. Its trust is limited to
   `repo:<owner>@<ownerId>/<repo>@<repoId>:ref:refs/heads/main`.
5. Write the database parameters of section 4 (`db/*`, then `neon/api-key`). Create the role passwords as random
   letters and digits (the example in `infrastructure/README.md`).
6. Deploy the rest by hand the first time, to see errors early: `npx cdk deploy 'ProMarketDev/*' --require-approval never --outputs-file cdk-outputs.json`
   after `dotnet publish` of `ProMarket.Api`, `ProMarket.Worker` and `ProMarket.DatabaseMigrator` for `linux-arm64`
   (see `infrastructure/README.md`, "Lambda deployment packages"). Without the publish output a placeholder package
   is deployed and the API does not run.
7. Invoke the migrator: `aws lambda invoke --function-name promarket-dev-database-migrator --payload '{}' --cli-binary-format raw-in-base64-out out.json --profile promarket --region eu-central-1`;
   expect `"Successful":true`.
8. Write the remaining parameters of section 4 (VAPID, verification key, allow list, support contact), create the
   smoke-test user, then register the first operator with `tools/scripts/register-operator.ps1`.
9. Create the Pages projects and publish the apps (the workflow does it, or `wrangler pages deploy` by hand), with
   `VITE_API_URL` the `HttpApiUrl` output, `VITE_COGNITO_DOMAIN` and the app client ids from the `Identity` outputs
   (`AdminWebClientId`, `ClientWebClientId`), and `VITE_CLIENT_URL` on the console set to the customer app's origin
   (it enables the "view the public page" link). Leave `VITE_PHONE_SIGN_IN` empty until D-5 and the phone pool exist.
10. Restore the deploy trigger of `.github/workflows/deploy-development.yml` in the same pull request that fills the
    config: replace `on: workflow_dispatch: {}` with

    ```yaml
    on:
      push:
        branches: [main]
      workflow_dispatch: {}
    ```

    and delete the "Manual only" comment. Add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as repository
    secrets. Merge; the push deploys.

11. Update `docs/claude-memory/project-status.md` (the environment now exists) and tick E-1 in docs/58.

## 6. Smoke checks after the first deploy

| Check                                                                                              | Expected                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `node tools/scripts/smoke-test.mjs --api-url <HttpApiUrl> --environment dev --region eu-central-1` | `/api/v1/health` 200 `healthy` with `environment: dev`, `/api/v1/me` without a token 401, signed-in session and `/me` 200 (needs the smoke-test parameters) |
| `GET <HttpApiUrl>/api/v1/public/trades` and `/cities`                                              | 200 with the seeded launch trades and Sharon cities; this proves migrations ran and the platform role connects                                              |
| `GET <HttpApiUrl>/api/v1/public/directory`                                                         | 200 (empty list on a new database)                                                                                                                          |
| `POST <HttpApiUrl>/api/v1/public/review-links/preview` with a bad token                            | An API 4xx problem body, not a gateway 401 (proves the anonymous POST route)                                                                                |
| Open both Pages hosts, `/` and `/auth/callback`                                                    | 200, a Content-Security-Policy header naming the API origin                                                                                                 |
| `node tools/scripts/pwa-check.mjs <customer app> <console>`                                        | Both install                                                                                                                                                |
| Sign up in the console with an allow-listed address, create a business, publish it                 | Public page `/p/<slug>` renders in the customer app                                                                                                         |
| Upload a picture in the console's business page                                                    | Succeeds (proves the media bucket, CORS and IAM); a `media.unavailable` means `MEDIA_BUCKET` is missing                                                     |
| Operator token against `/api/v1/platform/marketplace/verifications`                                | 200, then the operator screens in the console                                                                                                               |
| Customer: search, contact a business, chat                                                         | The inquiry reaches the console's inbox                                                                                                                     |
| Billing: start a checkout on a plan                                                                | The fake provider's page opens and completes (dev default), proving the anonymous `fake-payments` routes                                                    |
| CloudWatch: `/aws/lambda/promarket-dev-api` and `-worker-outbox`                                   | No errors; the daily jobs appear after the schedules fire                                                                                                   |
| AWS Budgets and Cost Explorer after one day                                                        | $0.00 (the $1 budget alerts on the first cent)                                                                                                              |

## 7. Cost table

Monthly, USD, as of 2026-12. Prices change: the owner checks each vendor's price list before approving a row marked
**Approval**. "Small launch" means about 20 paying professionals and a few thousand visits a month.

| Item                                                                                                                    | At zero traffic                        | At a small launch                                                                                                                                                                                                           | Needs the owner's approval?               |
| ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| AWS Lambda, API Gateway HTTP API, SQS, EventBridge Scheduler, CloudWatch logs (14 days), SSM standard parameters, X-Ray | $0 (free tier, the always-free part)   | $0 to under $1                                                                                                                                                                                                              | No (in the $1 budget, ADR-0021)           |
| S3 media bucket, private, pictures only                                                                                 | $0                                     | about $0.10                                                                                                                                                                                                                 | No (approved 2026-10-17)                  |
| Cognito Essentials, email sign-in, TOTP, passkeys                                                                       | $0 (10,000 monthly active users free)  | $0                                                                                                                                                                                                                          | No                                        |
| Neon Free plan                                                                                                          | $0                                     | $0 until a limit is near (the usage check emails at 70%)                                                                                                                                                                    | No                                        |
| Neon Launch plan                                                                                                        | not needed                             | about $5 to $20, usage based                                                                                                                                                                                                | **Approval**, before the pilot (ADR-0022) |
| Cloudflare Pages x2, Workers (SEO worker) and Cache API                                                                 | $0                                     | $0 (free plan limits cover it)                                                                                                                                                                                              | No                                        |
| GitHub Actions on a public repository                                                                                   | $0                                     | $0                                                                                                                                                                                                                          | No                                        |
| CDK bootstrap bucket, with the 14-day expiry rule                                                                       | about $0                               | about $0                                                                                                                                                                                                                    | No                                        |
| **D-1: domain** (a `.co.il` or `.com`, registrar yearly price)                                                          | $0 (dev uses `*.pages.dev`)            | about $1 to $2 a month on a yearly invoice                                                                                                                                                                                  | **Approval**                              |
| Route 53 hosted zone for a custom domain on AWS (`enableCustomDomain`)                                                  | not used                               | $0.50 a month plus pennies for queries; Cloudflare DNS instead is $0                                                                                                                                                        | **Approval**                              |
| CloudFront edge and WAF (`enableFrontendHosting`)                                                                       | off, not needed with Pages             | the Free plan is $0, but AWS refused CloudFront on the previous account                                                                                                                                                     | **Approval** (a later decision)           |
| CloudWatch alarms in dev                                                                                                | off                                    | the ten free alarms stay for production; beyond them $0.10 each                                                                                                                                                             | **Approval** beyond the free ten          |
| **D-4: payment provider** (Grow or PayPlus)                                                                             | $0 until a provider is signed          | a per-transaction fee (about 1% to 3% plus a fixed fee per charge) and possibly a monthly fee, per the signed contract; ProMarket takes no commission, so this is the owner's cost per subscription                         | **Approval**                              |
| **D-5: WhatsApp Cloud API** (sign-in codes, review requests, notifications)                                             | $0 until a business number is verified | Meta bills per message by category; an authentication message to an Israeli number is on the order of $0.03 to $0.05, so 1,000 sign-in codes a month is about $30 to $50. Verify Meta's current price list before approving | **Approval**                              |
| **Cognito phone pool** (docs/56 section 3.5: second pool, custom auth Lambdas, IAM)                                     | $0 (no fixed cost, Essentials or Lite) | $0 for the pool itself; the cost is the WhatsApp code that signs people in                                                                                                                                                  | **Approval**, together with D-5           |
| **Cognito SMS** (only if SMS is ever chosen instead of WhatsApp)                                                        | not used                               | SMS to Israel is billed per message by AWS End User Messaging and needs an origination identity; avoid unless D-2 changes                                                                                                   | **Approval**                              |
| SES for email (invitations, receipts), if Cognito's default sender is not enough                                        | $0                                     | $0.10 per 1,000 emails                                                                                                                                                                                                      | **Approval** if a new sender is verified  |
| Neon, S3 or Lambda overage                                                                                              | $0                                     | alarm at 70% of the Neon Free limits                                                                                                                                                                                        | n/a                                       |

Nothing above is added by the stacks except the free rows. The fixed-cost guard test
(`infrastructure/test/unit/fixed-cost-guard.test.ts`) fails CI on any fixed-cost resource.

## 8. What the repository already has ready for E-1 (2026-12-25)

- The API stack passes `VERIFICATION_DATA_KEY_*` and `PHONE_SIGN_IN_KEY_PARAMETER`, grants exact `ssm:GetParameter`
  on the key parameters, and owns the private media bucket with CORS for the apps (`MEDIA_BUCKET`).
  The studio-era `HEALTH_DATA_KEY_*` variable and its IAM statement are gone: no backend code reads them.
- The operator pool and its client exist in the `Identity` stack (no SMS, TOTP only).
- Anonymous `POST` routes under `/api/v1/public/*` (review-link preview, the fake payment page) have their own
  gateway route and throttle, so the JWT authorizer does not refuse them.
- Placeholders in `infrastructure/config/development.ts` and the workflow are marked `E-1`.

Known gaps that cost money or need a decision, left out on purpose:

| Gap                                                                                                                                  | Why it is not in the stack                                                                                                                                                                                                                           | Where it is decided |
| ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Anonymous gateway routes for `POST /api/v1/auth/phone/{start,verify,refresh}` and `POST /api/v1/webhooks/billing/{provider}`         | Both features answer 503 until D-5 and D-4. The routes also need a throttle that fits the API's reserved concurrency (the validator in `environment-config.ts` sums the anonymous bursts), so add them in the pull request that turns the feature on | D-4, D-5            |
| Cognito phone pool and its custom-auth Lambdas                                                                                       | docs/56 section 3.5 asks for the owner's approval                                                                                                                                                                                                    | D-5                 |
| WhatsApp environment variables (`PHONE_CODE_SENDER=whatsapp`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN_PARAMETER`)         | Billable                                                                                                                                                                                                                                             | D-5                 |
| An operator app client with `admin-web` callbacks                                                                                    | Needs app code as well                                                                                                                                                                                                                               | E-D                 |
| CloudFront, WAF, custom domain                                                                                                       | Cost and D-1                                                                                                                                                                                                                                         | D-1                 |
| Alarms and an alarm email in dev                                                                                                     | ADR-0012 amendment: the free ten alarms are kept for production                                                                                                                                                                                      | Owner               |
| Studio-named public route `/api/v1/public/studios/{slug}/...` in the API and Cloudflare Pages host names inside e2e and perf scripts | Removed by SR-7 (docs/57), not by E-1                                                                                                                                                                                                                | docs/57             |
