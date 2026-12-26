import { Stack } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";
import { dev } from "./helpers/synth";

function stackTemplate(childId: string) {
  const child = dev.node.findChild(childId);
  if (!Stack.isStack(child)) throw new Error(`${childId} is not a Stack`);
  return Template.fromStack(child);
}

function statements(template: Template) {
  return Object.values(template.findResources("AWS::IAM::Policy")).flatMap(
    (policy) => policy.Properties.PolicyDocument.Statement as { Action: string | string[]; Resource: unknown }[],
  );
}

const asText = (value: unknown) => JSON.stringify(value);

describe("the verification data key and the phone sign-in key (docs/55, docs/56, ADR-0026)", () => {
  const api = stackTemplate("Api");
  const messaging = stackTemplate("Messaging");

  const apiEnv = () => {
    const fn = Object.values(api.findResources("AWS::Lambda::Function")).find((f) =>
      String(f.Properties.FunctionName).endsWith("-api"),
    );
    return fn?.Properties.Environment.Variables as Record<string, unknown>;
  };

  it("the API names the key paths and the current version", () => {
    const env = apiEnv();
    expect(env.VERIFICATION_DATA_KEY_PARAMETER_PREFIX).toBe("/promarket/dev/verification/data-key/");
    expect(env.VERIFICATION_DATA_KEY_CURRENT_VERSION).toBe("1");
    expect(env.PHONE_SIGN_IN_KEY_PARAMETER).toBe("/promarket/dev/phone-sign-in/key");
  });

  it("passes no studio-era health key and does not switch phone sign-in or WhatsApp on", () => {
    const env = apiEnv();
    expect(Object.keys(env).filter((key) => key.startsWith("HEALTH_DATA_KEY"))).toEqual([]);
    expect(env.PHONE_CODE_SENDER).toBeUndefined();
    expect(Object.keys(env).filter((key) => key.startsWith("WHATSAPP_"))).toEqual([]);
  });

  it("only the API may read them, exact parameters, no wildcard and no KMS statement", () => {
    const reads = statements(api).filter((s) => asText(s.Resource).includes("verification/data-key"));
    expect(reads).toHaveLength(1);
    expect(reads[0].Action).toBe("ssm:GetParameter");
    expect(asText(reads[0].Resource)).toContain(":parameter/promarket/dev/verification/data-key/1");
    expect(asText(reads[0].Resource)).toContain(":parameter/promarket/dev/phone-sign-in/key");
    expect(asText(reads[0].Resource)).not.toContain("*");
    expect(asText(statements(api))).not.toContain("kms:");
    expect(asText(statements(api))).not.toContain("health/data-key");
    expect(asText(statements(messaging))).not.toContain("verification/data-key");
    expect(asText(statements(messaging))).not.toContain("phone-sign-in");
  });

  it("creates no parameter and no customer-managed key", () => {
    for (const template of [api, messaging]) {
      template.resourceCountIs("AWS::SSM::Parameter", 0);
      template.resourceCountIs("AWS::KMS::Key", 0);
    }
  });
});
