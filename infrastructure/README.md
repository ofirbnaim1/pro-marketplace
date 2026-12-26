# ProMarket AWS Infrastructure

AWS CDK (TypeScript) implementation of the ProMarket Phase 0 AWS foundation, per
[`docs/01_AWS_Infrastructure_LLD.md`](../docs/01_AWS_Infrastructure_LLD.md)
and the accepted ADRs under [`docs/ADR/`](../docs/ADR/).

## What this deploys

Per environment (`dev`, `stg`, `prod` - only `dev` is meant to actually be
deployed by this change set):

| Stack | Contents |
|---|---|
| `AccountBaseline` | AWS Budgets, Cost Anomaly Detection |
| `GitHubOidc` | GitHub Actions OIDC provider + per-environment deployment role |
| `Security` | IAM Access Analyzer (account) |
| `Identity` | Customer pool with the admin-web and client-web app clients; operator pool with the platform-admin-web client |
| `Database` | ProMarket.DatabaseMigrator Lambda, outside any VPC, reading the Neon credentials from SSM (ADR-0022). The database itself is a Neon project, not a CloudFormation resource |
| `Messaging` | One SQS work queue + DLQ, ProMarket.Worker Lambda routing by `MessageType` (ADR-0008 amendment) |
| `Api` | API Gateway HTTP API, ProMarket.Api Lambda, Cognito JWT authorizer |
| `Observability` | CloudWatch alarms (production only) + the `promarket-<env>-dashboard` page: API, Lambda against the concurrency quota, work queue, daily jobs and canary, Scheduler, Neon |

**Not on in dev**: the edge stack (CloudFront, WAF) and the custom domain (Route 53, ACM), both behind feature flags that stay off until a domain exists (D-1). The `Api` stack also holds the private media bucket for business pictures.

## Local AWS credentials (SSO)

`cdk diff` and `cdk deploy` need AWS credentials for the ProMarket development account. The account does not exist
yet (task E-1): `config/development.ts` holds the placeholder id `111111111111`. When it exists, follow
[`docs/59_Environment_Bring_Up_Runbook.md`](../docs/59_Environment_Bring_Up_Runbook.md) for the SSO profile,
bootstrap and first deploy. `cdk synth` and the unit tests need no credentials.

## Commands

Run from the repository root unless noted:

```bash
pnpm install                                  # installs the whole workspace, including infrastructure
pnpm --filter @promarket/infrastructure test      # CDK unit tests (vitest + aws-cdk-lib/assertions)
pnpm --filter @promarket/infrastructure run build # tsc --noEmit type-check
```

Or from `infrastructure/` directly:

```bash
pnpm test          # CDK unit tests
pnpm run build     # type-check
npx cdk synth       # synthesizes ProMarketDev, ProMarketStg and ProMarketProd
npx cdk diff 'ProMarketDev/*'   # requires AWS credentials for the dev account
npx cdk deploy 'ProMarketDev/*' --require-approval never
```

`cdk synth` always synthesizes all three environments' stacks in one run
(`ProMarketDev/*`, `ProMarketStg/*`, `ProMarketProd/*`); `cdk deploy`/`cdk diff` still
require you to name the stage explicitly, so staging/production can never be
deployed by accident.

## Environment configuration

Typed configuration lives in `config/environment-config.ts` (the shared
interface + `validateEnvironmentConfig`, which fails `cdk synth` on invalid
or unsafely-defaulted values) and `config/{development,staging,production}.ts`
(the per-environment values). Secrets are never stored here - only ARNs,
account IDs and non-secret settings.

`development.ts` holds placeholders until E-1 (AWS account `111111111111`, Neon project, Cloudflare Pages
hosts `*-placeholder.pages.dev`); region `eu-central-1` and the GitHub repo `ofirbnaim1/pro-marketplace` are real. `staging.ts` and `production.ts` use placeholder
account IDs (`000000000000`) and placeholder domains (`*.promarket.example`) -
they exist so `cdk synth` can validate their safety invariants (deletion
protection, alarm notifications, protected GitHub environment) without inventing real staging/production
infrastructure ahead of need. Replace the placeholders before those
environments are actually deployed.

## Lambda deployment packages

`lib/constructs/dotnet-lambda-code.ts` looks for each Lambda project's
publish output at:

```text
backend/<ProjectName>/bin/Release/net10.0/linux-arm64/publish
```

`deploy-development.yml` runs `dotnet publish --configuration Release
--runtime linux-arm64 --self-contained false` for `ProMarket.Api`, `ProMarket.Worker`
and `ProMarket.DatabaseMigrator` before `cdk synth`, in a build job with no AWS
token; the deploy job then runs `cdk deploy --app cdk.out` on that assembly (#558). If that folder does not
exist (e.g. running `cdk synth`/CDK tests on a machine without the .NET SDK
installed), a placeholder asset is used instead so infrastructure can still
be synthesized and reviewed - see
`lib/constructs/placeholder-lambda/NOT_A_REAL_PACKAGE.txt`. **A deployment
that resolves to the placeholder does not run real application code** -
always run the `dotnet publish` step (or `dotnet build`+publish locally)
before `cdk deploy`.

## GitHub OIDC setup (one-time, manual)

1. Confirm no OIDC provider for `token.actions.githubusercontent.com`
   already exists in the target AWS account
   (`aws iam list-open-id-connect-providers`). AWS allows only one
   provider per issuer URL per account - if one already exists (from
   another project), replace the `new OpenIdConnectProvider(...)` call in
   `lib/foundations/github-oidc-stack.ts` with
   `OpenIdConnectProvider.fromOpenIdConnectProviderArn(...)`.
2. Bootstrap the CDK toolkit in the target account/region (one-time, needs
   an administrator, not GitHub Actions):
   ```bash
   npx cdk bootstrap aws://<account id>/eu-central-1 --bootstrap-kms-key-id AWS_MANAGED_KEY
   ```
   Then add the zero-cost lifecycle rule to the assets bucket (ADR-0021). Each
   deploy uploads new Lambda bundles and nothing deletes the old ones: by
   two months they filled 8.6 GB and billed S3 storage on the platform ProMarket was copied from. The rule expires an
   asset 14 days after upload (CDK uploads it again when a deploy needs it)
   and removes the old version a day later. A later `cdk bootstrap` can reset
   the bucket's rules, so run this again after one:
   ```bash
   aws s3api put-bucket-lifecycle-configuration \
     --bucket cdk-hnb659fds-assets-<account id>-eu-central-1 \
     --lifecycle-configuration '{"Rules":[
       {"ID":"CleanupOldVersions","Filter":{"Prefix":""},"Status":"Enabled","NoncurrentVersionExpiration":{"NoncurrentDays":30}},
       {"ID":"AbortIncompleteMultipartUploads","Filter":{"Prefix":""},"Status":"Enabled","AbortIncompleteMultipartUpload":{"DaysAfterInitiation":1}},
       {"ID":"ProMarketZeroCostExpireOldAssets","Filter":{"Prefix":""},"Status":"Enabled","Expiration":{"Days":14},"NoncurrentVersionExpiration":{"NoncurrentDays":1}}]}'
   ```
3. Deploy `ProMarketDev/GitHubOidc` once with administrator credentials so the
   deployment role exists before CI first tries to assume it. Stacks inside a
   Stage are selected by path; `ProMarketDev-GitHubOidc` matches no stack:
   ```bash
   npx cdk deploy 'ProMarketDev/GitHubOidc'
   ```
4. No GitHub repository secrets are needed - `deploy-development.yml`
   assumes `arn:aws:iam::<account id>:role/promarket-dev-github-deploy` via
   OIDC. The trust policy restricts assumption to
   `repo:ofirbnaim1/pro-marketplace:ref:refs/heads/main` only.

## Database credentials (one-time per environment, manual)

The database is a Neon project per environment (ADR-0022). The migrator
reads four SSM SecureString parameters, which CloudFormation cannot create
and which never pass through CDK, so a person writes them:

| Parameter | Value |
|---|---|
| `/promarket/<env>/db/neon-connection-string` | The Neon owner role's `postgresql://` URL on the **direct** endpoint (no `-pooler`) |
| `/promarket/<env>/db/app-password` | Password of `promarket_app`, letters and digits only |
| `/promarket/<env>/db/platform-password` | Password of `promarket_platform`, the operator console's role (ADR-0023), letters and digits only |
| `/promarket/<env>/db/migrator-password` | Password of `promarket_migrator`, letters and digits only |

The migrator sets all three role passwords from these values on every run, so
changing a parameter and redeploying rotates it. In PowerShell, for dev:

```powershell
foreach ($name in 'app-password', 'platform-password', 'migrator-password') {
  $bytes = [byte[]]::new(24)
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $value = -join ($bytes | ForEach-Object { $_.ToString('x2') })
  aws ssm put-parameter --name "/promarket/dev/db/$name" --type SecureString --value $value --overwrite --profile promarket --region eu-central-1
}
```

### Neon API key (for the usage check)

`promarket-<env>-neon-usage` runs every six hours, reads the project's usage in
the current period from the Neon API and publishes the highest share of a
Free plan limit as `ProMarket/Database NeonFreeLimitPercent`. Production alarms
at 70% (`promarket-prod-neon-free-limit`). It needs a Neon API key that can
read the project, in `/promarket/<env>/neon/api-key`. Without it the function
fails, which shows in the Lambda errors alarm. To store it without echoing
it:

```powershell
$key = Read-Host -AsSecureString "Neon API key"
$plain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($key))
aws ssm put-parameter --name "/promarket/dev/neon/api-key" --type SecureString --value $plain --overwrite --profile promarket --region eu-central-1
```

## Cost-sensitive decisions

- No VPC, NAT gateway, interface endpoint or Secrets Manager secret
  (ADR-0022, ADR-0021). The fixed-cost guard test's allowlist is empty.
- The database is Neon on the Free plan: $0, with limits per project
  (100 CU-hours a month, 1 GB, 5 GB egress). Over a limit, Neon suspends
  the compute, so production moves to the Launch plan before the pilot.
- Database credentials are free standard SSM SecureString parameters on the
  AWS managed `aws/ssm` key.
- The Neon usage check costs $0: four Lambda runs a day, four Scheduler
  invocations, and one custom metric (ten are free per account).
- CloudWatch log retention is explicit everywhere (14 days in dev).
- IAM Access Analyzer instead of a Config-rule-based baseline (free vs.
  per-configuration-item billing).

## Known limitations / remaining work

- A CloudFront edge and a custom domain wait for D-1 (docs/59 section 7).
- Mandatory MFA specifically for `platform-admin-web` is not enforced
  per-app-client - Cognito MFA is pool-wide (`OPTIONAL`/TOTP). Enforcing
  "MFA required for platform admins only" needs a pre-token-generation
  Lambda trigger or a separate user pool; deferred to the
  Identity/Membership LLD phase.
- The outbox worker and ProMarket.DatabaseMigrator's bootstrap step are real,
  but there is no domain schema yet - by design (LLD section 11: "the goal
  in this phase is the migration mechanism, not the full domain schema").
- `staging.ts`/`production.ts` use placeholder AWS account IDs and domains.
- The Neon usage check reads only the current billing period. Neon resets
  usage on the first of the month, so the metric drops then.
