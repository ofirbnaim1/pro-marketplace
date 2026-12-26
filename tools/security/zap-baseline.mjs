#!/usr/bin/env node
/**
 * OWASP ZAP scan of a LOCAL ProMarket stack (`pnpm dev:all`, docs/local-run/README.md): a passive baseline of the API,
 * client-web and admin-web, and, with --active, an authenticated active scan of the API. Free tools only: ZAP itself
 * (Apache-2.0), run from a ZAP install (ZAP_HOME or --zap) or, when there is none, the `zaproxy/zap-stable` Docker
 * image. Development only: it signs in through the API's local sign-in page, which exists only with
 * PROMARKET_LOCAL_SIGN_IN=true, and the active scan writes junk data, so never point it at a shared environment.
 *
 *   node tools/security/zap-baseline.mjs [--api http://localhost:5080] [--client http://localhost:5174]
 *        [--admin http://localhost:5173] [--active] [--minutes 20] [--zap /opt/zap/zap.sh] [--out .local/security]
 *        [--fail-on high|medium|low|none] [--zap-heap 1g] [--zap-port 5390]
 *
 * Authentication: a throwaway scanner account (zap.scanner@example.com, created by the local sign-in page on first
 * use) gets a token and its own business, so the active scan's PUT, POST and DELETE requests land on the scanner's
 * data, never on the demo people's. The token goes to ZAP as an `Authorization` header (replacer rule) on API
 * requests only. Cross-account checks (IDOR, JWT tampering, rate limits) are in tools/security/dast-checks.mjs.
 *
 * Output: <out>/zap-<timestamp>/ with report.html, report.json and the plan ZAP ran; a summary by risk on stdout.
 * Exit code 1 when an alert at or above --fail-on (default high) remains. Findings are triaged in
 * docs/security/dast-2026-12.md; the rules that are expected locally (dev servers, plain http) are listed in
 * LOCAL_ONLY_RULES below and reported separately instead of failing the run.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const argv = process.argv.slice(2);
const option = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
const flag = (name) => argv.includes(name);

const api = option("--api", process.env.PROMARKET_API_URL ?? "http://localhost:5080").replace(/\/+$/, "");
const client = option("--client", "http://localhost:5174").replace(/\/+$/, "");
const admin = option("--admin", "http://localhost:5173").replace(/\/+$/, "");
const active = flag("--active");
const minutes = Number(option("--minutes", "20"));
const failOn = option("--fail-on", "high");
const outRoot = resolve(option("--out", join(root, ".local", "security")));
const zapScript = option("--zap", process.env.ZAP_HOME ? join(process.env.ZAP_HOME, "zap.sh") : null);
const scannerEmail = option("--scanner-email", "zap.scanner@example.com");

for (const url of [api, client, admin]) {
  const host = new URL(url).hostname;
  if (!(host === "localhost" || host === "127.0.0.1" || host.endsWith(".localhost"))) {
    console.error(`Refusing to scan ${url}: this script is for a local stack only.`);
    process.exit(2);
  }
}

/**
 * Rules whose alerts are expected on the local dev stack and checked elsewhere for the deployed apps: Vite's dev
 * server sends no CSP (the deployed `_headers` does, see infrastructure/lib/web/pages-headers.ts and its test), and
 * plain http has no HSTS. Reported, never failing.
 */
export const LOCAL_ONLY_RULES = new Map([
  ["10038", "CSP header not set: Vite dev server; deployed apps get the CSP from _headers"],
  ["10035", "Strict-Transport-Security: plain http locally"],
  ["10055", "CSP directive findings on the dev server's own responses"],
  ["10109", "Modern web application: informational"],
  ["10049", "Storable and cacheable content: informational"],
  ["10027", "Information disclosure, suspicious comments: Vite dev bundles keep comments"],
  ["10096", "Timestamp disclosure: informational (dates in JSON)"],
  ["90004", "Cross-origin isolation (COEP) not set: no SharedArrayBuffer use, not needed"],
]);

const RISKS = ["Informational", "Low", "Medium", "High"];
const failLevel = { none: 99, low: 1, medium: 2, high: 3 }[failOn] ?? 3;

async function json(response, what) {
  const text = await response.text();
  if (!response.ok) throw new Error(`${what}: ${response.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

/** A token for the scanner account through the local sign-in page (no PKCE, as seed-demo-activity.mjs does). */
async function scannerToken() {
  const redirectUri = "http://localhost/zap-callback";
  const choose = new URL(`${api}/local-auth/choose`);
  choose.search = new URLSearchParams({
    client_id: "local-admin-web",
    redirect_uri: redirectUri,
    state: "zap",
    email: scannerEmail,
  }).toString();
  const chosen = await fetch(choose, { redirect: "manual" });
  const location = chosen.headers.get("location");
  if (!location)
    throw new Error(`local sign-in answered ${chosen.status}; is the API running with PROMARKET_LOCAL_SIGN_IN?`);
  const code = new URL(location).searchParams.get("code");
  const token = await json(
    await fetch(`${api}/local-auth/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: "local-admin-web",
        code,
        redirect_uri: redirectUri,
      }),
    }),
    "token",
  );
  return token.access_token;
}

/** The scanner's own business (created once), so authenticated scan requests have a real tenant id. */
async function scannerBusiness(token) {
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  await json(await fetch(`${api}/api/v1/session`, { method: "POST", headers }), "session");
  const me = await json(await fetch(`${api}/api/v1/me`, { headers }), "me");
  const owned = me.memberships?.find((m) => m.role === "owner");
  if (owned?.organization?.id) return owned.organization.id;
  const created = await json(
    await fetch(`${api}/api/v1/organizations`, {
      method: "POST",
      headers,
      body: JSON.stringify({ displayName: "ZAP scanner business", slug: "zap-scanner-business" }),
    }),
    "create business",
  );
  return created.id;
}

function plan({ token, organizationId, outDir, specFile }) {
  const apiRegex = `${api.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}.*`;
  const tenant = `${api}/api/v1/organizations/${organizationId}`;
  const seedUrls = [
    `${api}/api/v1/health`,
    `${api}/api/v1/public/trades`,
    `${api}/api/v1/public/cities`,
    `${api}/api/v1/public/directory?trade=mizug-avir&city=raanana&limit=20`,
    `${api}/api/v1/public/directory/counts`,
    `${api}/api/v1/public/directory/slugs?limit=50`,
    `${api}/api/v1/public/businesses/demo-kor-hasharon`,
    `${api}/api/v1/public/businesses/demo-kor-hasharon/reviews`,
    `${api}/api/v1/me`,
    `${api}/api/v1/me/inquiries`,
    `${api}/api/v1/plans`,
    ...(organizationId
      ? [
          tenant,
          `${tenant}/business/page`,
          `${tenant}/business/reviews`,
          `${tenant}/business/review-requests`,
          `${tenant}/business/verification`,
          `${tenant}/inquiries`,
          `${tenant}/members`,
          `${tenant}/billing`,
          `${tenant}/me/notifications`,
          `${tenant}/business/pictures`,
        ]
      : []),
    `${client}/`,
    `${client}/login`,
    `${client}/p/demo-kor-hasharon`,
    `${client}/mizug-avir/raanana`,
    `${admin}/`,
    `${admin}/login`,
    `${admin}/operator`,
  ];
  // Never scan the local sign-in page or account deletion: the first is dev-only, the second would end the session.
  const excludeApi = [`${api}/local-auth.*`, `${api}/api/v1/me$`, `${api}/local-media/.*`];
  const jobs = [
    {
      type: "replacer",
      parameters: { deleteAllRules: true },
      rules: [
        {
          description: "scanner token on API requests",
          url: apiRegex,
          matchType: "req_header",
          matchString: "Authorization",
          matchRegex: false,
          replacementString: `Bearer ${token}`,
          tokenProcessing: false,
        },
      ],
    },
    {
      type: "openapi",
      parameters: {
        apiFile: specFile,
        targetUrl: api,
        context: "api",
      },
    },
    { type: "requestor", requests: seedUrls.map((url) => ({ url, method: "GET" })) },
    { type: "spider", parameters: { context: "client-web", url: `${client}/`, maxDuration: 2 } },
    { type: "spider", parameters: { context: "admin-web", url: `${admin}/`, maxDuration: 2 } },
    { type: "passiveScan-wait", parameters: { maxDuration: 10 } },
  ];
  if (active) {
    jobs.push({
      type: "activeScan",
      parameters: { context: "api", maxScanDurationInMins: minutes, maxRuleDurationInMins: 3, threadPerHost: 2 },
      policyDefinition: { defaultStrength: "medium", defaultThreshold: "medium" },
    });
    jobs.push({ type: "passiveScan-wait", parameters: { maxDuration: 5 } });
  }
  jobs.push(
    { type: "report", parameters: { template: "traditional-html", reportDir: outDir, reportFile: "report.html" } },
    { type: "report", parameters: { template: "traditional-json", reportDir: outDir, reportFile: "report.json" } },
  );
  return {
    env: {
      contexts: [
        { name: "api", urls: [api], includePaths: [apiRegex], excludePaths: excludeApi },
        {
          name: "client-web",
          urls: [client],
          includePaths: [`${client}.*`],
          excludePaths: [`${client}/api/.*`, `${client}/local-auth.*`, `${client}/@.*`, `${client}/node_modules/.*`],
        },
        {
          name: "admin-web",
          urls: [admin],
          includePaths: [`${admin}.*`],
          excludePaths: [`${admin}/api/.*`, `${admin}/local-auth.*`, `${admin}/@.*`, `${admin}/node_modules/.*`],
        },
      ],
      parameters: { failOnError: false, failOnWarning: false, progressToStdout: true },
    },
    jobs,
  };
}

function runZap(planFile, outDir) {
  if (zapScript && existsSync(zapScript)) {
    // zap.sh takes the heap as an argument (default: a quarter of the machine's memory); 1 GB is plenty here.
    const heap = `-Xmx${option("--zap-heap", "1g")}`;
    const port = option("--zap-port", "5390");
    return spawnSync(zapScript, [heap, "-cmd", "-autorun", planFile, "-port", port, "-config", "api.disablekey=true"], {
      stdio: "inherit",
    }).status;
  }
  const docker = spawnSync("docker", ["info"], { stdio: "ignore" });
  if (docker.status !== 0) {
    console.error(
      "No ZAP: set ZAP_HOME (or --zap path/to/zap.sh) to a ZAP install, or start Docker (zaproxy/zap-stable).",
    );
    process.exit(2);
  }
  // Host networking so the container reaches localhost; the plan, the contract copy and the reports live in the output
  // folder, mounted at the same path so the plan's paths hold inside the container.
  return spawnSync(
    "docker",
    [
      "run",
      "--rm",
      "--network",
      "host",
      "-v",
      `${outDir}:${outDir}:rw`,
      "zaproxy/zap-stable",
      "zap.sh",
      "-cmd",
      "-autorun",
      planFile,
    ],
    { stdio: "inherit" },
  ).status;
}

function summarize(outDir) {
  const report = JSON.parse(readFileSync(join(outDir, "report.json"), "utf8"));
  const alerts = new Map();
  for (const site of report.site ?? []) {
    for (const alert of site.alerts ?? []) {
      const key = alert.pluginid;
      const entry = alerts.get(key) ?? { ...alert, sites: new Set(), count: 0 };
      entry.sites.add(site["@name"]);
      entry.count += Number(alert.count ?? alert.instances?.length ?? 1);
      entry.riskcode = String(Math.max(Number(entry.riskcode), Number(alert.riskcode)));
      alerts.set(key, entry);
    }
  }
  let worst = -1;
  const rows = [...alerts.values()].sort((a, b) => Number(b.riskcode) - Number(a.riskcode));
  console.log("\nZAP alerts (one line per rule):");
  for (const alert of rows) {
    const risk = Number(alert.riskcode);
    const local = LOCAL_ONLY_RULES.get(String(alert.pluginid));
    if (!local) worst = Math.max(worst, risk);
    console.log(
      `  ${RISKS[risk].padEnd(13)} ${String(alert.pluginid).padEnd(6)} ${alert.alert} (${alert.count} on ${[...alert.sites].join(", ")})${local ? `  [local only: ${local}]` : ""}`,
    );
  }
  console.log(`\nReport: ${join(outDir, "report.html")}`);
  return worst;
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const outDir = join(outRoot, `zap-${stamp}`);
mkdirSync(outDir, { recursive: true });

const token = await scannerToken();
const organizationId = await scannerBusiness(token);
// ZAP 2.16's OpenAPI 3.1 reader reports the contract's `info.license` as an error ("attribute
// info.license.identifier is missing", with or without the identifier); it still imports every path. It reads a copy
// without the license block, so a real import error is not hidden among that one.
const specFile = join(outDir, "promarket-api.v1.yaml");
writeFileSync(
  specFile,
  readFileSync(join(root, "contracts", "openapi", "promarket-api.v1.yaml"), "utf8").replace(
    /^ {2}license:\n(?: {4}.*\n)+/m,
    "",
  ),
);
const planFile = join(outDir, "plan.yaml");
// JSON is YAML; ZAP's automation framework reads either. The token is in this file: it stays in .local (git-ignored)
// and is a local sign-in token that expires within the hour.
writeFileSync(planFile, JSON.stringify(plan({ token, organizationId, outDir, specFile }), null, 2));
console.log(
  `ZAP ${active ? "baseline + authenticated active scan" : "baseline"}: api ${api}, client ${client}, admin ${admin}`,
);
const status = runZap(planFile, outDir);
if (!existsSync(join(outDir, "report.json"))) {
  console.error(`ZAP finished with ${status} and wrote no report.`);
  process.exit(2);
}
const worst = summarize(outDir);
process.exit(worst >= failLevel ? 1 : 0);
