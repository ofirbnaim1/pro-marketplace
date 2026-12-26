import { ProMarketEnvironmentConfig, validateEnvironmentConfig } from "./environment-config";

/**
 * Staging configuration. Not deployed by this change set - it exists so that
 * `cdk synth`/`cdk diff` can validate the staging shape (LLD section 39) and
 * so staging never has to be invented under production-launch pressure.
 *
 * TODO before staging is actually deployed: replace the placeholder AWS
 * account id, domain and Cognito callback URLs with real values.
 */
const stagingConfig: ProMarketEnvironmentConfig = {
  environmentName: "stg",
  accountId: "000000000000", // placeholder - staging account not yet provisioned
  region: "eu-central-1",

  apiName: "promarket-stg-http-api",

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
    apiReservedConcurrency: 20,
    workerReservedConcurrency: 10,
  },

  observability: {
    enableTracing: true,
    logRetentionDays: 30,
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
    githubEnvironment: "staging",
  },

  featureFlags: {
    enableCustomDomain: false,
    enableFrontendHosting: false,
    enableWaf: false,
  },

  // Below the stage's 50 and 100 (board #404, S-A), and both bursts together below the API's reserved concurrency,
  // so anonymous traffic can never take every execution (a 70-request burst gave 50 503s on 2026-10-20). Per-client
  // limits are the API's own counters.
  publicThrottle: {
    reads: { rateLimit: 10, burstLimit: 12 },
    join: { rateLimit: 2, burstLimit: 4 },
    signIn: { rateLimit: 1, burstLimit: 2 },
  },

  // OPS-1: as development; the three anonymous bursts (12 + 4 + 2) stay below the API's 20 reserved executions.
  abuseThrottle: {
    writes: { rateLimit: 2, burstLimit: 4 },
  },

  corsAllowedOrigins: ["https://staging-admin.promarket.example", "https://staging-client.promarket.example"],

  // The members app's host; a change means members register their passkeys again (docs/36 F-4).
  passkeyRelyingPartyId: "staging-client.promarket.example",

  cognitoCallbackUrls: {
    adminWeb: ["https://staging-admin.promarket.example/auth/callback"],
    clientWeb: ["https://staging-client.promarket.example/auth/callback"],
    platformAdminWeb: ["https://staging-admin.promarket.example/operator/auth/callback"],
  },
  cognitoLogoutUrls: {
    adminWeb: ["https://staging-admin.promarket.example/"],
    clientWeb: ["https://staging-client.promarket.example/"],
    platformAdminWeb: ["https://staging-admin.promarket.example/operator/login"],
  },

  tags: {
    owner: "Platform",
    costCenter: "ProMarket",
  },
};

export default validateEnvironmentConfig(stagingConfig);
