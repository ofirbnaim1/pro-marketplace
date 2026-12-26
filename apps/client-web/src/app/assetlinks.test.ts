// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// docs/61 section 4: Google Play's app (a Trusted Web Activity) opens this site without a browser bar only when
// /.well-known/assetlinks.json names its package and signing key. Every statement must name the package the
// Bubblewrap manifest builds, or Android shows the address bar over the app.
const root = resolve(__dirname, "../../../..");
const read = (path: string) => JSON.parse(readFileSync(resolve(root, path), "utf8")) as unknown;

describe("Android asset links", () => {
  const links = read("apps/client-web/public/.well-known/assetlinks.json");
  const twa = read("mobile/android/customer/twa-manifest.json") as {
    packageId: string;
    fingerprints: { value: string }[];
  };

  it("is a list of statements for this app's package and its keys", () => {
    expect(Array.isArray(links)).toBe(true);
    for (const statement of links as { relation: string[]; target: Record<string, unknown> }[]) {
      expect(statement.relation).toContain("delegate_permission/common.handle_all_urls");
      expect(statement.target.namespace).toBe("android_app");
      expect(statement.target.package_name).toBe(twa.packageId);
      expect(statement.target.sha256_cert_fingerprints).toEqual(twa.fingerprints.map((f) => f.value));
    }
  });
});
