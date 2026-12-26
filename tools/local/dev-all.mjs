#!/usr/bin/env node
// One command for the whole ProMarket stack on a developer machine (docs/local-run/README.md):
//
//   pnpm dev:all            database, migrations, demo data, API, both apps
//   pnpm dev:all --reset    the same on a fresh database (drops the local database first)
//   pnpm dev:all --no-apps  database and API only
//
// Runs on Windows (PowerShell, cmd, Git Bash), macOS and Linux with Node 22+, pnpm and the .NET 10 SDK. PostgreSQL 18
// comes from Docker (docker-compose.local.yml) when Docker is there, otherwise from PROMARKET_DB_* (see below).
// Development only: it turns on PROMARKET_ENVIRONMENT=local, the local sign-in page, the local picture folder and the
// local daily run (`pnpm dev:daily`), which the API refuses anywhere else.
//
// Environment (all optional):
//   PROMARKET_DB_HOST, PROMARKET_DB_PORT, PROMARKET_DB_NAME           default localhost, 5432, promarket
//   PROMARKET_DB_MASTER_USER, PROMARKET_DB_MASTER_PASSWORD           default promarket / promarket (docker compose)
//   PROMARKET_DB_ROLE_PASSWORD   password of the three runtime roles   default promarketlocaldev (letters/digits only)
//   PROMARKET_NO_DOCKER=1        never start Docker, use the server above
//   PROMARKET_API_PORT           default 5080
//   PROMARKET_CLIENT_PORT, PROMARKET_ADMIN_PORT   default 5174 and 5173 (the API's links follow them)
//   PROMARKET_DOTNET_CONFIGURATION  default Debug
//   PROMARKET_LOCAL_DIR          default .local (pictures and demo state; the e2e suite keeps its own)

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { delimiter, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { installDemoPhotos } from "./demo-photos.mjs";
import { seedDemoActivity } from "./seed-demo-activity.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const args = new Set(process.argv.slice(2));
const isWindows = process.platform === "win32";
const env = process.env;

const apiPort = Number(env.PROMARKET_API_PORT ?? 5080);
const apiUrl = `http://localhost:${apiPort}`;
const clientPort = Number(env.PROMARKET_CLIENT_PORT ?? 5174);
const adminPort = Number(env.PROMARKET_ADMIN_PORT ?? 5173);
const clientUrl = `http://localhost:${clientPort}`;
const adminUrl = `http://localhost:${adminPort}`;
const configuration = env.PROMARKET_DOTNET_CONFIGURATION ?? "Debug";
const db = {
  host: env.PROMARKET_DB_HOST ?? "localhost",
  port: env.PROMARKET_DB_PORT ?? "5432",
  name: env.PROMARKET_DB_NAME ?? "promarket",
  masterUser: env.PROMARKET_DB_MASTER_USER ?? "promarket",
  masterPassword: env.PROMARKET_DB_MASTER_PASSWORD ?? "promarket",
  rolePassword: env.PROMARKET_DB_ROLE_PASSWORD ?? "promarketlocaldev",
};
const localDir = env.PROMARKET_LOCAL_DIR ?? join(root, ".local");
const children = [];

const say = (text) => console.log(`\x1b[36m[dev:all]\x1b[0m ${text}`);
const fail = (text) => {
  console.error(`\x1b[31m[dev:all] ${text}\x1b[0m`);
  stopAll(1);
};

// Semgrep spawn-shell-true: a shell only on Windows, where pnpm and docker are .cmd shims that Node 22 refuses to
// spawn without one (CVE-2024-27980). Every command and argument is a literal from this file (configuration and ports
// come from the developer's own environment), never input from outside the machine.
function has(command, versionArgs = ["--version"]) {
  // nosemgrep: javascript.lang.security.audit.spawn-shell-true.spawn-shell-true
  return spawnSync(command, versionArgs, { stdio: "ignore", shell: isWindows }).status === 0;
}

function run(command, commandArgs, extraEnv = {}, label = command) {
  say(`${label}…`);
  // nosemgrep: javascript.lang.security.audit.spawn-shell-true.spawn-shell-true
  const result = spawnSync(command, commandArgs, {
    cwd: root,
    stdio: "inherit",
    shell: isWindows,
    env: { ...env, ...extraEnv },
  });
  if (result.status !== 0) fail(`${label} failed (exit ${result.status}).`);
}

function start(name, command, commandArgs, extraEnv, color) {
  // nosemgrep: javascript.lang.security.audit.spawn-shell-true.spawn-shell-true
  const child = spawn(command, commandArgs, { cwd: root, shell: isWindows, env: { ...env, ...extraEnv } });
  const prefix = `\x1b[${color}m[${name}]\x1b[0m `;
  const forward = (stream, out) => {
    let rest = "";
    stream.on("data", (chunk) => {
      const lines = (rest + chunk.toString()).split(/\r?\n/);
      rest = lines.pop() ?? "";
      for (const line of lines) out.write(prefix + readable(line) + "\n");
    });
  };
  forward(child.stdout, process.stdout);
  forward(child.stderr, process.stderr);
  child.on("exit", (code) => {
    if (!stopping) fail(`${name} stopped (exit ${code}).`);
  });
  children.push(child);
  return child;
}

/** The API logs compact JSON; show the message (and an error) instead of the whole object. */
function readable(line) {
  if (!line.startsWith('{"@t"')) return line;
  try {
    const entry = JSON.parse(line);
    const level = entry["@l"] ? `${entry["@l"]}: ` : "";
    return `${level}${entry["@m"] ?? ""}${entry["@x"] ? `\n${entry["@x"]}` : ""}`;
  } catch {
    return line;
  }
}

let stopping = false;
function stopAll(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode !== null) continue;
    if (isWindows) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else child.kill("SIGTERM");
  }
  process.exit(code);
}
process.on("SIGINT", () => stopAll(0));
process.on("SIGTERM", () => stopAll(0));

async function waitFor(url, what, seconds = 180) {
  for (let i = 0; i < seconds; i++) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  fail(`${what} did not answer at ${url} within ${seconds} s.`);
}

// 1. Tools.
if (!has("dotnet")) fail("The .NET 10 SDK is missing (https://dotnet.microsoft.com/download).");
if (!has("pnpm")) fail("pnpm is missing: corepack enable (comes with Node 22+).");

// 2. PostgreSQL 18.
const useDocker = !env.PROMARKET_NO_DOCKER && !env.PROMARKET_DB_HOST && has("docker", ["info"]);
if (useDocker) {
  if (args.has("--reset"))
    run(
      "docker",
      ["compose", "-f", "docker-compose.local.yml", "down", "-v"],
      {},
      "Removing the local database volume",
    );
  run(
    "docker",
    ["compose", "-f", "docker-compose.local.yml", "up", "-d", "--wait", "postgres"],
    {},
    "Starting PostgreSQL 18 in Docker",
  );
} else {
  say(`No Docker (or PROMARKET_DB_HOST set): using PostgreSQL at ${db.host}:${db.port} as ${db.masterUser}.`);
}

// 3. Migrations and demo data (the migrator creates the database if it is missing).
const migratorEnv = {
  DATABASE_HOST: db.host,
  DATABASE_PORT: db.port,
  DATABASE_NAME: db.name,
  DATABASE_MASTER_USERNAME: db.masterUser,
  DATABASE_MASTER_PASSWORD: db.masterPassword,
  DATABASE_APPLICATION_PASSWORD: db.rolePassword,
  DATABASE_PLATFORM_PASSWORD: db.rolePassword,
  DATABASE_MIGRATOR_PASSWORD: db.rolePassword,
  DATABASE_CREATE_IF_MISSING: "true",
};
if (args.has("--reset")) {
  // Docker's volume is gone already; on another server the migrator drops the local database first.
  if (!useDocker) migratorEnv.DATABASE_DROP_FIRST = "true";
  rmSync(join(localDir, "demo-state.json"), { force: true });
}
if (!args.has("--no-seed")) {
  migratorEnv.DATABASE_SEED_FILES = [
    join(root, "tools", "database", "seed-local-directory.sql"),
    join(root, "tools", "database", "seed-local-demo-accounts.sql"),
  ].join(delimiter);
}
run(
  "dotnet",
  ["run", "-c", configuration, "--project", "backend/ProMarket.DatabaseMigrator"],
  migratorEnv,
  "Migrating the database and loading demo data",
);

// 4. The API, as a normal Kestrel app (it switches to Lambda hosting only on Lambda).
mkdirSync(join(localDir, "media"), { recursive: true });
if (!args.has("--no-seed")) {
  say(`Demo photos: ${installDemoPhotos(join(localDir, "media"))} business pictures in the local picture store`);
}
const connection = `Host=${db.host};Port=${db.port};Database=${db.name};SSL Mode=Disable`;
start(
  "api",
  "dotnet",
  ["run", "-c", configuration, "--no-launch-profile", "--project", "backend/ProMarket.Api"],
  {
    ASPNETCORE_URLS: apiUrl,
    PROMARKET_ENVIRONMENT: "local",
    PROMARKET_LOCAL_SIGN_IN: "true",
    // The stand-in sign-in has no authenticator app: the operator second factor (SEC-3) is off in a local run only.
    PROMARKET_OPERATOR_MFA: "off",
    // Phone sign-in (M-6): codes go to this log instead of WhatsApp.
    PROMARKET_LOCAL_PHONE_SIGN_IN: "true",
    PROMARKET_LOCAL_API_URL: apiUrl,
    MEDIA_LOCAL_DIRECTORY: join(localDir, "media"),
    // The Worker's daily jobs on demand: `pnpm dev:daily` (POST /local-dev/daily-run, loopback only).
    PROMARKET_LOCAL_DAILY_RUN: "true",
    CLIENT_APP_URL: clientUrl,
    ADMIN_APP_URL: adminUrl,
    DATABASE_APP_CONNECTION_STRING: `${connection};Username=promarket_app;Password=${db.rolePassword}`,
    DATABASE_PLATFORM_CONNECTION_STRING: `${connection};Username=promarket_platform;Password=${db.rolePassword}`,
  },
  "35",
);
say(`Waiting for the API at ${apiUrl}…`);
await waitFor(`${apiUrl}/api/v1/health`, "The API");

// 5. Demo activity through the API (once per database).
let reviewLink;
if (!args.has("--no-seed")) {
  try {
    reviewLink = (await seedDemoActivity(apiUrl, say)).reviewLink;
  } catch (error) {
    say(`Demo activity failed (the stack still runs): ${error.message}`);
  }
}

// 6. Both apps, each calling the API through its own dev server (no CORS) and signing in on the local page.
if (!args.has("--no-apps")) {
  for (const [name, filter, url, port, clientId, color] of [
    ["client-web", "@promarket/client-web", clientUrl, clientPort, "local-client-web", "32"],
    ["admin-web", "@promarket/admin-web", adminUrl, adminPort, "local-admin-web", "33"],
  ]) {
    start(
      name,
      "pnpm",
      ["--filter", filter, "exec", "vite", "--port", String(port), "--strictPort"],
      {
        PROMARKET_API_PROXY: apiUrl,
        VITE_API_URL: "",
        VITE_COGNITO_DOMAIN: `${url}/local-auth`,
        VITE_COGNITO_CLIENT_ID: clientId,
        // Phone sign-in first (M-6), as the API runs with PROMARKET_LOCAL_PHONE_SIGN_IN; email stays one tap away.
        VITE_PHONE_SIGN_IN: "true",
        // The customer app's "for professionals" page (MKT-1) sends a professional to the console's sign-up.
        VITE_CONSOLE_URL: adminUrl,
        // The team's sign-in at /operator/login (OPS-1): the local stand-in for the operator pool's client.
        ...(name === "admin-web"
          ? { VITE_OPERATOR_COGNITO_DOMAIN: `${url}/local-auth`, VITE_OPERATOR_COGNITO_CLIENT_ID: "local-operator-web" }
          : {}),
      },
      color,
    );
  }
  await waitFor(clientUrl, "client-web", 120);
  await waitFor(adminUrl, "admin-web", 120);
}

console.log(`
\x1b[1mProMarket runs locally.\x1b[0m  Ctrl+C stops everything.

  Customer app (client-web):  ${clientUrl}
  Console (admin-web):        ${adminUrl}
  Operator queues:            ${adminUrl}/operator/login  (the team's own sign-in)
  API:                        ${apiUrl}/api/v1/health   (OpenAPI: ${apiUrl}/openapi/v1.json)

  Sign in: the "התחברות" button opens a local page; pick a demo person (no password):
    דנה – לקוחה                 dana.demo@example.com     customer: inquiries, reviews
    אבי – בעל מקצוע             avi.demo@example.com      owns "קור השרון מיזוג אוויר" (console)
    צוות ProMarket – מפעיל      operator.demo@example.com operator queues: sign in at /operator/login
    יוסי – לקוח נוסף            yossi.demo@example.com    a second customer
  ${reviewLink ? `Open review link: ${reviewLink.replace("http://localhost:5174", clientUrl)}  (phone 050-000-0103)` : ""}
`);
if (!existsSync(join(root, "node_modules"))) say("Tip: run pnpm install first if the apps fail to start.");
