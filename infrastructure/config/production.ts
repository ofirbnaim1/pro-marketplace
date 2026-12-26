import { ProMarketEnvironmentConfig, validateEnvironmentConfig } from "./environment-config";

/**
 * Production configuration. Not deployed by this change set - it exists so
 * that `cdk synth` validates the production safety invariants (deletion
 * protection, no auto-pause, non-zero minimum ACU, alarm notifications,
 * protected GitHub environment) enforced by validateEnvironmentConfig().
 *
 * TODO before production is actually deployed: replace the placeholder AWS
 * account id, domain, hosted zone id, Cognito callback URLs and alarm email
 * with real, reviewed values. Production must live in its own AWS account
 * per ADR-0014.
 */
const productionConfig: ProMarketEnvironmentConfig = {
  environmentName: "prod",
  accountId: "000000000000", // placeholder - production account not yet provisioned
  region: "eu-central-1",

  apiName: "promarket-prod-http-api",

  domainName: undefined,
  hostedZoneId: undefined,

  enableDeletionProtection: true,

  operatorMfa: "required",

  // Placeholder until the project exists (ADR-0022: one Neon project per environment).
  neon: { projectId: "not-created-yet" },

  lambda: {
    apiMemoryMb: 1024,
    apiTimeoutSeconds: 30,
    workerMemoryMb: 1024,
    workerTimeoutSeconds: 120,
    apiReservedConcurrency: 50,
    workerReservedConcurrency: 20,
  },

  observability: {
    enableTracing: true,
    logRetentionDays: 90,
    alarmsEnabled: true,
    alarmNotificationsEnabled: true,
    alarmEmail: "aws-alerts@promarket.example",
    // OPS-1: needs the owner's approval (US$0.10 a month); see docs/runbooks/abuse-protection.md.
    signInAbuseAlarmEnabled: false,
  },

  cost: {
    monthlyBudgetUsd: 1,
    alertEmail: "aws-alerts@promarket.example",
  },

  github: {
    owner: "ofirbnaim1",
    ownerId: 238946999,
    repo: "pro-marketplace",
    repoId: 1509686202,
    allowedBranch: "main",
    githubEnvironment: "production",
  },

  featureFlags: {
    enableCustomDomain: false,
    enableFrontendHosting: true,
    enableWaf: true,
  },

  // Below the stage's 50 and 100 (board #404, S-A), and both bursts together below the API's reserved concurrency,
  // so anonymous traffic can never take every execution (a 70-request burst gave 50 503s on 2026-10-20). Per-client
  // limits are the API's own counters.
  publicThrottle: {
    reads: { rateLimit: 10, burstLimit: 12 },
    join: { rateLimit: 2, burstLimit: 4 },
    signIn: { rateLimit: 1, burstLimit: 2 },
  },

  // OPS-1: a code request is a billed message; the API's daily caps (docs/runbooks/abuse-protection.md) sit behind this.
  abuseThrottle: {
    writes: { rateLimit: 5, burstLimit: 10 },
  },

  corsAllowedOrigins: ["https://app.promarket.example", "https://client.promarket.example"],

  // The members app's host; a change means members register their passkeys again (docs/36 F-4).
  passkeyRelyingPartyId: "client.promarket.example",

  cognitoCallbackUrls: {
    adminWeb: ["https://app.promarket.example/auth/callback"],
    clientWeb: ["https://client.promarket.example/auth/callback"],
    platformAdminWeb: ["https://app.promarket.example/operator/auth/callback"],
  },
  cognitoLogoutUrls: {
    adminWeb: ["https://app.promarket.example/"],
    clientWeb: ["https://client.promarket.example/"],
    platformAdminWeb: ["https://app.promarket.example/operator/login"],
  },

  tags: {
    owner: "Platform",
    costCenter: "ProMarket",
  },
};

export default validateEnvironmentConfig(productionConfig);
