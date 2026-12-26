import { App } from "aws-cdk-lib";
import cdkJson from "../../../cdk.json";
import developmentConfig from "../../../config/development";
import productionConfig from "../../../config/production";
import { ProMarketStage } from "../../../lib/promarket-stage";

/**
 * Synthesizes the dev and prod stages once and shares them across every test
 * file (synthesis is not free - dozens of resources per environment). The app
 * gets the context from cdk.json, so tests see the same feature flags as
 * `cdk synth` and fail on the same template validation errors.
 *
 * `devWithPhoneSignIn` is dev with phone sign-in's routes open to its tokens.
 * `prodWithLogEventAlarms` is prod with the PERF-1 log-event alarms on, which cost money and are off by default.
 * `devWithEdge` is dev with the edge stack switched on. Dev runs without it
 * until AWS verifies the account for CloudFront, but the edge code must stay
 * tested for dev as well as prod.
 */
function synthesize() {
  const app = new App({ context: cdkJson.context });
  const dev = new ProMarketStage(app, "TestProMarketDev", { config: developmentConfig, buildVersion: "test-sha" });
  const prod = new ProMarketStage(app, "TestProMarketProd", { config: productionConfig, buildVersion: "test-sha" });
  const devWithEdge = new ProMarketStage(app, "TestProMarketDevWithEdge", {
    config: {
      ...developmentConfig,
      featureFlags: { ...developmentConfig.featureFlags, enableFrontendHosting: true, enableWaf: true },
    },
    buildVersion: "test-sha",
  });
  // Dev with phone sign-in on (docs/security/dast-2026-12.md F-9): its tokens' second issuer reaches the account routes.
  const devWithPhoneSignIn = new ProMarketStage(app, "TestProMarketDevWithPhoneSignIn", {
    config: { ...developmentConfig, featureFlags: { ...developmentConfig.featureFlags, enablePhoneSignIn: true } },
    buildVersion: "test-sha",
  });
  // Production with the log-event alarms on (PERF-1): off by default, since they are beyond the ten free alarms.
  const prodWithLogEventAlarms = new ProMarketStage(app, "TestProMarketProdWithLogEventAlarms", {
    config: { ...productionConfig, observability: { ...productionConfig.observability, logEventAlarmsEnabled: true } },
    buildVersion: "test-sha",
  });
  app.synth();
  return { dev, prod, devWithEdge, devWithPhoneSignIn, prodWithLogEventAlarms };
}

export const { dev, prod, devWithEdge, devWithPhoneSignIn, prodWithLogEventAlarms } = synthesize();
