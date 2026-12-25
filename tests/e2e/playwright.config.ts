import { mkdirSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";
import {
  adminPort,
  adminUrl,
  apiPort,
  clientPort,
  clientUrl,
  repoRoot,
  runTag,
  stackDir,
  stackLog,
} from "./support/env";

// E2E_CHROME=/usr/bin/google-chrome runs the suite on an installed Chrome where Playwright's own Chromium cannot be
// downloaded; CI installs Playwright's Chromium and leaves it unset.
const executablePath = process.env.E2E_CHROME || undefined;
const journeysOnly = !process.env.E2E_NO_SERVERS;

// The journeys' stack (support/env.ts): dev-all on a fresh database, its whole output in the stack log, where the
// specs read the phone sign-in codes. E2E_REUSE_STACK=1 uses a stack that already runs (with E2E_STACK_LOG).
const reuseStack = process.env.E2E_REUSE_STACK === "1";
if (journeysOnly && !reuseStack) {
  mkdirSync(stackDir, { recursive: true });
  // The a11y specs (support/local-stack.ts) then use this stack: its ports and its demo state.
  process.env.PROMARKET_LOCAL_DIR = stackDir;
  process.env.PROMARKET_API_PORT = String(apiPort);
  process.env.PROMARKET_ADMIN_PORT = String(adminPort);
  process.env.PROMARKET_CLIENT_PORT = String(clientPort);
}
const stackEnv: Record<string, string> = {
  PROMARKET_API_PORT: String(apiPort),
  PROMARKET_ADMIN_PORT: String(adminPort),
  PROMARKET_CLIENT_PORT: String(clientPort),
  // Never Docker's volume of `pnpm dev:all`: a database of its own on the server given (docs/local-run section 5),
  // dropped and created again by --reset.
  PROMARKET_DB_HOST: process.env.PROMARKET_DB_HOST ?? "localhost",
  PROMARKET_DB_NAME: process.env.PROMARKET_DB_NAME ?? "promarket_e2e",
  PROMARKET_NO_DOCKER: "1",
  PROMARKET_LOCAL_DIR: stackDir,
  E2E_RUN_TAG: runTag,
};

const phone = { viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const computer = { viewport: { width: 1280, height: 860 } };

export default defineConfig({
  testDir: "./specs",
  // The journeys share one database and run one after another.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 300_000,
  // A fresh Vite dev server compiles each screen on its first visit.
  expect: { timeout: 30_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    locale: "he-IL",
    timezoneId: "Asia/Jerusalem",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: executablePath ? { executablePath, args: ["--no-sandbox"] } : {},
  },
  projects: [
    // The journeys verified by hand on 2026-12-25, end to end on the local stack, each at both widths of D15.
    {
      name: "journeys-360",
      testDir: "./specs/journeys",
      use: { browserName: "chromium", ...phone },
    },
    {
      name: "journeys-1280",
      testDir: "./specs/journeys",
      use: { browserName: "chromium", ...computer },
    },
    {
      // The design system's preview page from disk (no app, no sign-in): axe on the primitives at phone width.
      name: "design-system",
      testDir: "./specs/design-system",
      use: { ...devices["Pixel 7"] },
    },
    {
      // Board #347, O1: both apps install on a phone, by Chrome's own check; no sign-in.
      name: "pwa",
      testDir: "./specs/pwa",
    },
    {
      // The console build on a made-up origin with every API answer mocked (support/mocked-console.ts): no stack, no
      // sign-in. E2E_NO_SERVERS=1 skips the stack below when only this project runs.
      name: "mocked",
      testDir: "./specs/mocked",
    },
    {
      // A11Y-1 (IS 5568, WCAG 2.1 AA): every customer, professional and operator screen of the local stack
      // (`pnpm dev:all`, no AWS) at 360 and 1280 px with axe, keyboard and reflow checks. Run it with
      // E2E_NO_SERVERS=1 against the running stack: `pnpm e2e --project=a11y`.
      name: "a11y",
      testDir: "./specs/a11y",
    },
  ],
  webServer: journeysOnly
    ? [
        {
          // Database, migrations, demo seed and activity, API, both apps; ready when the customer app answers (the
          // apps start last). The shell redirect keeps the output in the stack log on Windows too.
          command: `node tools/local/dev-all.mjs --reset > "${stackLog}" 2>&1`,
          cwd: repoRoot,
          url: clientUrl,
          reuseExistingServer: reuseStack,
          // The first run builds the API and the migrator.
          timeout: 600_000,
          env: stackEnv,
        },
        {
          // Already up when the customer app is; listed so Playwright also waits for the console.
          command: 'node -e "setInterval(() => {}, 1 << 30)"',
          url: adminUrl,
          reuseExistingServer: true,
          timeout: 600_000,
        },
      ]
    : [],
});
