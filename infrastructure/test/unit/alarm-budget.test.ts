import { App, Stack } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";
import cdkJson from "../../cdk.json";
import productionConfig from "../../config/production";
import { ProMarketStage } from "../../lib/promarket-stage";
import { dev, prod } from "./helpers/synth";

function alarmNames(stage: typeof dev): string[] {
  return stage.node
    .findAll()
    .filter(Stack.isStack)
    .flatMap((stack) => Object.values(Template.fromStack(stack).findResources("AWS::CloudWatch::Alarm")))
    .map((alarm) => alarm.Properties.AlarmName as string)
    .sort();
}

describe("Alarm budget (ADR-0012 amendment, ADR-0021)", () => {
  it("development has no CloudWatch alarms", () => {
    // The ten free alarms are pooled across the Organization; development
    // would otherwise use them up and turn production's alarms into a cost.
    expect(alarmNames(dev)).toEqual([]);
  });

  it("production has exactly the ten alarms ADR-0012 lists, all free", () => {
    expect(alarmNames(prod)).toEqual(
      [
        "cloudfront-5xx-rate",
        "lambda-errors",
        "lambda-throttles",
        "api-duration-p99",
        "work-dlq-messages",
        "work-oldest-message-age",
        "neon-free-limit",
        "ses-bounce-rate",
        "ses-complaint-rate",
        "canary-failure",
      ]
        .map((name) => `promarket-prod-${name}`)
        .sort(),
    );
  });
});

describe("The optional sign-in abuse alarm (OPS-1)", () => {
  it("is the eleventh alarm, so it exists only behind its flag, and then is a plain threshold alarm on the filter's metric", () => {
    const withAlarm = new ProMarketStage(new App({ context: cdkJson.context }), "ProdWithSignInAlarm", {
      config: {
        ...productionConfig,
        observability: { ...productionConfig.observability, signInAbuseAlarmEnabled: true },
      },
      buildVersion: "test-sha",
    });
    const names = alarmNames(withAlarm);
    expect(names).toHaveLength(11);
    expect(names).toContain("promarket-prod-sign-in-abuse");
    const template = Template.fromStack(withAlarm.node.findChild("Observability") as Stack);
    template.hasResourceProperties("AWS::CloudWatch::Alarm", {
      AlarmName: "promarket-prod-sign-in-abuse",
      Namespace: "ProMarket/Abuse",
      MetricName: "PhoneSignInRefused",
      Statistic: "Sum",
      Threshold: 50,
    });
  });
});
