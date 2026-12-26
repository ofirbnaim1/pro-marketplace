import { Stack } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";
import { LOG_EVENT_METRICS, LOG_EVENT_NAMESPACE, anyTermPattern } from "../../lib/observability/observability-stack";
import { dev, prod, prodWithLogEventAlarms } from "./helpers/synth";

function observabilityStack(stage: typeof dev): Stack {
  const child = stage.node.tryFindChild("Observability");
  if (!child || !Stack.isStack(child)) throw new Error("stage has no Observability stack");
  return child;
}

/** The dashboard body is a Fn::Join of strings and references; flattened, its text is searchable. */
function dashboardBody(stage: typeof dev): string {
  const template = Template.fromStack(observabilityStack(stage));
  const dashboards = Object.values(template.findResources("AWS::CloudWatch::Dashboard"));
  expect(dashboards).toHaveLength(1);
  return JSON.stringify(dashboards[0].Properties.DashboardBody);
}

describe("Dashboard (night board #136, B3)", () => {
  it("development shows the queue, the concurrency quota, the daily jobs, the canary and Neon, with no alarm", () => {
    const body = dashboardBody(dev);
    // Queue names arrive as cross-stack imports, so the export names stand in for them.
    for (const expected of [
      "WorkQueueDeadLetterQueue",
      "ApproximateNumberOfMessagesNotVisible",
      "ApproximateAgeOfOldestMessage",
      "ConcurrentExecutions",
      "AWS/Scheduler",
      "promarket-dev-neon-usage",
      "promarket-dev-api-canary",
      "NeonFreeLimitPercent",
    ]) {
      expect(body).toContain(expected);
    }
    Template.fromStack(observabilityStack(dev)).resourceCountIs("AWS::CloudWatch::Alarm", 0);
  });

  it("production has the same page without the development canary", () => {
    const body = dashboardBody(prod);
    expect(body).toContain("TestProMarketProd-Messaging");
    expect(body).toContain("WorkQueueDeadLetterQueue");
    expect(body).toContain("promarket-prod-neon-usage");
    expect(body).not.toContain("api-canary");
  });

  it("stays inside the free tier: at most fifty metrics on the one dashboard", () => {
    const body = dashboardBody(dev);
    // Every metric line in a dashboard body starts with its namespace in an array: ["AWS/Lambda", ...].
    const metricLines = body.match(/\[\\"(AWS\/[A-Za-z0-9]+|ProMarket\/[A-Za-z]+)\\"/g) ?? [];
    expect(metricLines.length).toBeGreaterThan(10);
    expect(metricLines.length).toBeLessThanOrEqual(50);
  });
});

function apiFunctionLogging(stage: typeof dev): Record<string, unknown> {
  const child = stage.node.findChild("Api");
  if (!Stack.isStack(child)) throw new Error("stage has no Api stack");
  const functions = Object.values(Template.fromStack(child).findResources("AWS::Lambda::Function")).filter(
    (fn) => fn.Properties.Runtime === "dotnet10",
  );
  expect(functions).toHaveLength(1);
  return functions[0].Properties.LoggingConfig;
}

describe("Cold starts are measurable on dev (board #686 W-6)", () => {
  it("development writes Lambda's report lines (init time, duration, memory): system logs at INFO", () => {
    expect(apiFunctionLogging(dev)).toMatchObject({ LogFormat: "JSON", SystemLogLevel: "INFO" });
  });

  it("production keeps system logs at WARN", () => {
    expect(apiFunctionLogging(prod)).toMatchObject({ LogFormat: "JSON", SystemLogLevel: "WARN" });
  });
});

describe("Log-event metrics (PERF-1, docs/19 section 6)", () => {
  function filters(stage: typeof dev) {
    return Object.values(Template.fromStack(observabilityStack(stage)).findResources("AWS::Logs::MetricFilter")).filter(
      (f) => f.Properties.MetricTransformations[0].MetricNamespace === LOG_EVENT_NAMESPACE,
    );
  }

  it("counts API 5xx, phone sign-in failures, webhook failures, failed jobs and app errors in every environment", () => {
    for (const stage of [dev, prod]) {
      const found = filters(stage);
      expect(found.map((f) => f.Properties.MetricTransformations[0].MetricName).sort()).toEqual(
        LOG_EVENT_METRICS.map((m) => m.id).sort(),
      );
      for (const f of found) {
        const [transformation] = f.Properties.MetricTransformations;
        expect(transformation.MetricNamespace).toBe(LOG_EVENT_NAMESPACE);
        expect(transformation.MetricValue).toBe("1");
        // No default value: nothing is published (or billed) while nothing matches; no dimensions, one metric each.
        expect(transformation.DefaultValue).toBeUndefined();
        expect(transformation.Dimensions).toBeUndefined();
      }
    }
  });

  it("matches quoted terms, so the pattern works on JSON lines and on lines Lambda wraps", () => {
    expect(anyTermPattern(["job.failed"])).toBe('"job.failed"');
    expect(anyTermPattern(["a.b", "c.d"])).toBe('?"a.b" ?"c.d"');
    const phone = filters(prod).find((f) => f.Properties.MetricTransformations[0].MetricName === "PhoneSignInFailures");
    expect(phone?.Properties.FilterPattern).toContain('?"phone_sign_in.verify.rejected"');
    // Failed jobs are counted on the worker's log group, the rest on the API's.
    const groupOf = (id: string) =>
      JSON.stringify(
        filters(prod).find((f) => f.Properties.MetricTransformations[0].MetricName === id)?.Properties.LogGroupName,
      );
    expect(groupOf("JobFailures")).not.toBe(groupOf("ApiServerErrors"));
    expect(groupOf("PhoneSignInFailures")).toBe(groupOf("ApiServerErrors"));
  });

  it("stays at most ten custom metrics with Neon's and the sign-in abuse metric (OPS-1), the free tier", () => {
    expect(LOG_EVENT_METRICS.length + 2).toBeLessThanOrEqual(10);
  });

  it("puts the events on the dashboard", () => {
    const body = dashboardBody(prod);
    for (const metric of LOG_EVENT_METRICS) expect(body).toContain(metric.id);
  });

  it("adds the log-event alarms only when the owner turns them on, each on one metric", () => {
    const names = Object.values(
      Template.fromStack(observabilityStack(prodWithLogEventAlarms)).findResources("AWS::CloudWatch::Alarm"),
    ).map((a) => a.Properties.AlarmName as string);
    for (const name of ["api-5xx", "phone-sign-in-failures", "billing-webhook-failures", "job-failures"]) {
      expect(names).toContain(`promarket-prod-${name}`);
    }
    expect(names).toHaveLength(10);
  });
});

describe("Phone sign-in abuse signal (OPS-1)", () => {
  it("builds one custom metric from two free metric filters on the API's log, in every environment", () => {
    for (const stage of [dev, prod]) {
      const template = Template.fromStack(observabilityStack(stage));
      const filters = Object.values(template.findResources("AWS::Logs::MetricFilter")).filter(
        (f) => f.Properties.MetricTransformations[0].MetricNamespace === "ProMarket/Abuse",
      );
      expect(filters).toHaveLength(2);
      for (const filter of filters) {
        expect(filter.Properties.MetricTransformations).toEqual([
          { MetricNamespace: "ProMarket/Abuse", MetricName: "PhoneSignInRefused", MetricValue: "1" },
        ]);
      }
      expect(filters.map((f) => f.Properties.FilterPattern).sort()).toEqual([
        '{ $.RequestPath = "/api/v1/auth/phone/start" && $.StatusCode = 503 }',
        '{ $.RequestPath = "/api/v1/auth/phone/verify" && $.StatusCode >= 400 }',
      ]);
    }
  });

  it("graphs it on the dashboard", () => {
    expect(dashboardBody(dev)).toContain("PhoneSignInRefused");
  });

  it("adds no alarm until the owner approves the eleventh one (US$0.10 a month)", () => {
    const template = Template.fromStack(observabilityStack(prod));
    const names = Object.values(template.findResources("AWS::CloudWatch::Alarm")).map((a) => a.Properties.AlarmName);
    expect(names).not.toContain("promarket-prod-sign-in-abuse");
  });
});
