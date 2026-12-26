import { Stack } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";
import { dev, prod } from "./helpers/synth";

const asText = (value: unknown) => JSON.stringify(value);

describe("the Turnstile secret key (OPS-1)", () => {
  for (const [name, stage] of [
    ["dev", dev],
    ["prod", prod],
  ] as const) {
    const child = stage.node.findChild("Api");
    if (!Stack.isStack(child)) throw new Error("Api is not a Stack");
    const api = Template.fromStack(child);

    it(`${name}: names the parameter for the API and grants reading that one name only`, () => {
      const fn = Object.values(api.findResources("AWS::Lambda::Function")).find((f) =>
        String(f.Properties.FunctionName).endsWith("-api"),
      );
      expect(fn?.Properties.Environment.Variables.TURNSTILE_SECRET_PARAMETER).toBe(
        `/promarket/${name}/turnstile/secretKey`,
      );

      const reads = Object.values(api.findResources("AWS::IAM::Policy"))
        .flatMap((p) => p.Properties.PolicyDocument.Statement as { Action: unknown; Resource: unknown }[])
        .filter((s) => asText(s.Resource).includes("turnstile/secretKey"));
      expect(reads).toHaveLength(1);
      expect(asText(reads[0].Action)).toContain("ssm:GetParameter");
      expect(asText(reads[0].Action)).not.toContain("ssm:PutParameter");
      expect(asText(reads[0].Resource)).not.toContain("*");
    });

    it(`${name}: creates no parameter, and no key policy statement: a person writes the secret`, () => {
      api.resourceCountIs("AWS::SSM::Parameter", 0);
      expect(asText(api.toJSON().Resources)).not.toContain("kms:Decrypt");
    });
  }
});
