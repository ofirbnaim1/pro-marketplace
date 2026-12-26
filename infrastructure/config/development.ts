import { ProMarketEnvironmentConfig, validateEnvironmentConfig } from "./environment-config";

/**
 * Development environment configuration.
 *
 * PLACEHOLDERS (docs/59, task E-1): ProMarket has no AWS account, Neon project or Cloudflare Pages projects yet, so
 * every value marked "E-1" below is an obvious stand-in that `cdk synth` accepts and no real resource matches. Fill
 * them in the order docs/59 gives, in the same PR that restores the push trigger of deploy-development.yml.
 * Root domain and hosted zone are not configured (D-1), so featureFlags.enableCustomDomain stays false and the HTTP
 * API uses its default execute-api endpoint.
 */
const developmentConfig: ProMarketEnvironmentConfig = {
  environmentName: "dev",
  accountId: "111111111111", // E-1: the 12-digit id of the ProMarket AWS account
  region: "eu-central-1",

  apiName: "promarket-dev-http-api",

  domainName: undefined,
  hostedZoneId: undefined,

  enableDeletionProtection: false,

  // Testing phase: operators sign in with a password; TOTP stays available to whoever sets it up.
  operatorMfa: "optional",

  // E-1: the ProMarket Neon project in Frankfurt (ADR-0022): its id, and the production branch's pooled host.
  neon: {
    projectId: "promarket-dev-placeholder",
    pooledHost: "ep-placeholder-pooler.eu-central-1.aws.neon.tech",
    databaseName: "neondb",
  },

  // The API runs at production's 1024 MB: Lambda's CPU grows with memory, and a
  // new instance's first request took about 0.4 s instead of 0.8 s (2026-12-13).
  // The account refused more than 512 MB on 2026-10-14; that cap is gone.
  lambda: {
    apiMemoryMb: 1024,
    apiTimeoutSeconds: 30,
    workerMemoryMb: 512,
    workerTimeoutSeconds: 60,
    apiReservedConcurrency: 20,
    workerReservedConcurrency: 5,
  },

  observability: {
    enableTracing: true,
    logRetentionDays: 14,
    // ADR-0012 amendment: no alarms in development. The ten free alarms are
    // shared by the whole Organization and are kept for production.
    alarmsEnabled: false,
    // No approved alarm channel provided for dev yet; production requires this to be true.
    alarmNotificationsEnabled: false,
    alarmEmail: undefined,
    // OPS-1: needs the owner's approval (US$0.10 a month); see docs/runbooks/abuse-protection.md.
    signInAbuseAlarmEnabled: false,
  },

  // ADR-0021: $1 budget that alerts on the first cent.
  cost: {
    monthlyBudgetUsd: 1,
    // E-1: an inbox the owner reads (placeholder: example.com is reserved and delivers nowhere).
    alertEmail: "alerts@example.com",
    // E-1: delete this line when the new account has no AWS services anomaly monitor yet (the baseline then creates
    // one). If AWS created `Default-Services-Monitor` when Cost Explorer was enabled, put its ARN here instead:
    // an account holds only one such monitor.
    existingAnomalyMonitorArn: "arn:aws:ce::111111111111:anomalymonitor/00000000-0000-0000-0000-000000000000",
  },

  // E-1: read the ids with `gh api repos/<owner>/<repo>/actions/oidc/customization/sub` (see GitHubDeploymentConfig).
  github: {
    owner: "ofirbnaim1",
    ownerId: 238946999,
    repo: "pro-marketplace",
    repoId: 1509686202,
    allowedBranch: "main",
    githubEnvironment: undefined,
  },

  // The edge stack is off: the apps live on Cloudflare Pages and call the API on its execute-api URL (ADR-0027),
  // which costs nothing. A CloudFront edge is a later decision (docs/59 section 7).
  featureFlags: {
    enableCustomDomain: false,
    enableFrontendHosting: false,
    enableWaf: false,
    enableSmokeTestSignIn: true,
    enableDevCanary: true,
    enableSignUpAllowList: true,
  },

  // E-1: the two Cloudflare Pages sites come first (the professional console, apps/admin-web, and the customer app,
  // apps/client-web). The API builds invitation and review links from the first callback of each app (ADR-0027).
  // The `*-placeholder.pages.dev` hosts match no real project: replace both with the Pages project names chosen at
  // E-1. localhost stays for developers running the apps on their machines.
  // Below the stage's 50 and 100 (board #404, S-A), and both bursts together below the API's reserved concurrency,
  // so anonymous traffic can never take every execution (a 70-request burst gave 50 503s on 2026-10-20). Per-client
  // limits are the API's own counters.
  publicThrottle: {
    reads: { rateLimit: 10, burstLimit: 12 },
    join: { rateLimit: 2, burstLimit: 4 },
    signIn: { rateLimit: 1, burstLimit: 2 },
  },

  // OPS-1: the three anonymous bursts together (12 + 4 + 2) stay below the API's 20 reserved executions.
  abuseThrottle: {
    writes: { rateLimit: 2, burstLimit: 4 },
  },

  corsAllowedOrigins: [
    "https://promarket-console-placeholder.pages.dev",
    "https://promarket-customer-placeholder.pages.dev",
    "http://localhost:5173",
    "http://localhost:5174",
    "http://localhost:5175",
  ],

  // E-1: the customer app's host (a callback host below); a change means customers register their passkeys again.
  passkeyRelyingPartyId: "promarket-customer-placeholder.pages.dev",

  cognitoCallbackUrls: {
    adminWeb: ["https://promarket-console-placeholder.pages.dev/auth/callback", "http://localhost:5173/auth/callback"],
    clientWeb: [
      "https://promarket-customer-placeholder.pages.dev/auth/callback",
      "http://localhost:5174/auth/callback",
    ],
    // The operator pool's client signs the team in to the console's /operator screens (task OPS-1).
    platformAdminWeb: [
      "https://promarket-console-placeholder.pages.dev/operator/auth/callback",
      "http://localhost:5173/operator/auth/callback",
    ],
  },
  cognitoLogoutUrls: {
    adminWeb: ["https://promarket-console-placeholder.pages.dev/", "http://localhost:5173/"],
    clientWeb: ["https://promarket-customer-placeholder.pages.dev/", "http://localhost:5174/"],
    platformAdminWeb: [
      "https://promarket-console-placeholder.pages.dev/operator/login",
      "http://localhost:5173/operator/login",
    ],
  },

  tags: {
    owner: "Platform",
    costCenter: "ProMarket",
  },
};

export default validateEnvironmentConfig(developmentConfig);
