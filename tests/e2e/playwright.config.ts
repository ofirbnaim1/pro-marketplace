import { defineConfig, devices } from "@playwright/test";
import { adminUrl, clientUrl, sessionStatePath, resolveAppEnv, viteEnv } from "./support/env";

// The dev API and Cognito settings for the two Vite dev servers (support/env.ts). When they cannot be resolved the
// servers still start, from apps/<app>/.env.local if there is one, and the sign-in setup skips.
const appEnv = resolveAppEnv();

export default defineConfig({
  testDir: "./specs",
  // The specs share one studio and one user; run them one at a time.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    locale: "he-IL",
    timezoneId: "Asia/Jerusalem",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    // A Chrome already on the machine instead of Playwright's download (E2E_CHROME=/usr/bin/google-chrome).
    ...(process.env.E2E_CHROME ? { launchOptions: { executablePath: process.env.E2E_CHROME } } : {}),
  },
  projects: [
    // The sign-in spec: one real Hosted UI sign-in per app, saved as storage state for the rest.
    { name: "sign-in", testMatch: /auth\.setup\.ts/, use: { ...devices["Desktop Chrome"] } },
    {
      name: "admin-web",
      testDir: "./specs/admin",
      dependencies: ["sign-in"],
      use: { ...devices["Desktop Chrome"], baseURL: adminUrl, storageState: sessionStatePath },
    },
    {
      name: "client-web",
      testDir: "./specs/client",
      dependencies: ["sign-in"],
      // The member app is a phone PWA.
      use: { ...devices["Pixel 7"], baseURL: clientUrl, storageState: sessionStatePath },
    },
    {
      // The design system's preview page from disk (no app, no sign-in): axe on the primitives at phone width.
      name: "design-system",
      testDir: "./specs/design-system",
      use: { ...devices["Pixel 7"] },
    },
    {
      // SYNC 4, communications (day board #208): templates, an announcement and its delivery lines, at phone width.
      name: "sync4",
      testDir: "./specs/sync4",
      dependencies: ["sign-in"],
      use: { ...devices["Pixel 7"], storageState: sessionStatePath },
    },
    {
      // Board #347, O1: both apps install on a phone, by Chrome's own check; no sign-in.
      name: "pwa",
      testDir: "./specs/pwa",
    },
    {
      // SYNC 7, member import, notes and tags (day board #321, Z3): a fresh e2e owner at 1280px and a staff member at
      // 360px sign in through the Hosted UI themselves; each sizes its own context (support/screens.ts).
      name: "sync7",
      testDir: "./specs/sync7",
    },
    {
      // The console build on a made-up origin with every API answer mocked (support/mocked-console.ts): no dev, no
      // sign-in, no Vite server. E2E_NO_SERVERS=1 skips the two dev servers below when only this project runs.
      name: "mocked",
      testDir: "./specs/mocked",
    },
    {
      // D15 (#317): every screen of both apps on phones, tablets and computers. Each test sizes its own contexts
      // (support/screens.ts). E2E_SCREENSHOTS=1 also keeps a full-page picture of each for review.
      name: "screens",
      testDir: "./specs/screens",
      dependencies: ["sign-in"],
    },
    {
      // A11Y-1 (IS 5568, WCAG 2.1 AA): every customer, professional and operator screen of the local stack
      // (`pnpm dev:all`, no AWS) at 360 and 1280 px with axe, keyboard and reflow checks. Run it with
      // E2E_NO_SERVERS=1 against the running stack: `pnpm e2e --project=a11y`.
      name: "a11y",
      testDir: "./specs/a11y",
    },
  ],
  webServer: process.env.E2E_NO_SERVERS
    ? []
    : [
        {
          command: "pnpm --filter @promarket/admin-web dev",
          url: adminUrl,
          reuseExistingServer: true,
          timeout: 120_000,
          env: viteEnv(appEnv, "admin-web"),
        },
        {
          command: "pnpm --filter @promarket/client-web dev",
          url: clientUrl,
          reuseExistingServer: true,
          timeout: 120_000,
          env: viteEnv(appEnv, "client-web"),
        },
      ],
});
