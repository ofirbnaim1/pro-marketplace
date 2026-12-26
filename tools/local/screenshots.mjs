#!/usr/bin/env node
// Screenshots of the local stack's main screens at 360 px and 1280 px (D15), for a quick look after a change. Needs
// the stack from `pnpm dev:all` and a Chrome or Chromium; drives it over the DevTools protocol (no extra packages).
//
//   node tools/local/screenshots.mjs [outDir]       default docs/local-run/screenshots
//   CHROME=/path/to/chrome node tools/local/screenshots.mjs
//
// Signed-in screens get a session from the local sign-in page (tools/local/seed-demo-activity.mjs's tokenFor), put
// into the app's storage the way the app keeps it after its own sign-in.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tokenFor, demo } from "./seed-demo-activity.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const outDir = process.argv[2] ?? join(root, "docs", "local-run", "screenshots");
const api = process.env.PROMARKET_API_URL ?? "http://localhost:5080";
const client = `http://localhost:${process.env.PROMARKET_CLIENT_PORT ?? 5174}`;
const admin = `http://localhost:${process.env.PROMARKET_ADMIN_PORT ?? 5173}`;
const chrome =
  process.env.CHROME ??
  [
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  ].find((path) => existsSync(path));
if (!chrome) throw new Error("No Chrome found; set CHROME=/path/to/chrome.");

const state = JSON.parse(readFileSync(join(process.env.PROMARKET_LOCAL_DIR ?? join(root, ".local"), "demo-state.json"), "utf8"));
const reviewHash = state.reviewLink ? state.reviewLink.split("#")[1] : "";
const pro = `/o/${demo.business.slug}`;

// The first inquiry of the demo customer (seeded with a short chat), for the chat screens on both sides.
const customerToken = await tokenFor(api, demo.customer, "local-client-web");
const inquiries = await fetch(`${api}/api/v1/me/inquiries`, { headers: { Authorization: `Bearer ${customerToken}` } })
  .then((response) => (response.ok ? response.json() : { items: [] }))
  .catch(() => ({ items: [] }));
const inquiryId = inquiries.items?.[0]?.id;

// [file, app, path, subject or null]
const shots = [
  ["01-customer-home", client, "/", null],
  ["02-results", client, "/mizug-avir/raanana", null],
  ["03-business-page", client, `/p/${demo.business.slug}`, null],
  ["04-contact-form", client, `/p/${demo.business.slug}/contact`, demo.customer],
  ["05-my-inquiries", client, "/me/inquiries", demo.customer],
  ...(inquiryId ? [["05b-inquiry-chat", client, `/me/inquiries/${inquiryId}`, demo.customer]] : []),
  ["06-review-link", client, `/r#${reviewHash}`, demo.customer],
  ["07-customer-profile", client, "/me", demo.customer],
  ["08-phone-sign-in", client, "/login", null],
  [
    "09-local-sign-in",
    api,
    `/local-auth/oauth2/authorize?client_id=local-client-web&redirect_uri=${encodeURIComponent(`${client}/auth/callback`)}&state=x`,
    null,
  ],
  ["10-console-today", admin, `${pro}/today`, demo.pro],
  ["11-console-inquiries", admin, `${pro}/inquiries`, demo.pro],
  ...(inquiryId ? [["11b-console-inquiry", admin, `${pro}/inquiries/${inquiryId}`, demo.pro]] : []),
  ["12-console-reviews", admin, `${pro}/reviews`, demo.pro],
  ["13-console-business-page", admin, `${pro}/business`, demo.pro],
  ["14-console-verification", admin, `/o/${demo.business2.slug}/verification`, demo.pro2],
  ["15-console-onboarding", admin, `/o/${demo.business2.slug}/start`, demo.pro2],
  ["16-console-billing", admin, `${pro}/billing`, demo.pro],
  ["20-operator-verifications", admin, "/operator/verifications", demo.operator],
  ["21-operator-reviews", admin, "/operator/reviews", demo.operator],
  ["22-operator-subscriptions", admin, "/operator/subscriptions", demo.operator],
  // Task TRUST-1: complaints and licences.
  ...(inquiryId ? [["05c-report-problem", client, `/me/inquiries/${inquiryId}/report`, demo.customer]] : []),
  ["03b-business-page-licensed", client, "/p/demo-hashmal-or", null],
  ["02b-results-licensed", client, "/chashmal/raanana", null],
  ["17-console-complaints", admin, `${pro}/complaints`, demo.pro],
  ["23-operator-complaints", admin, "/operator/complaints", demo.operator],
];

const profile = mkdtempSync(join(tmpdir(), "promarket-shots-"));
const port = 9333;
const browser = spawn(
  chrome,
  [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--hide-scrollbars",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    "--lang=he-IL",
    "about:blank",
  ],
  { stdio: "ignore" },
);

async function json(url) {
  for (let i = 0; i < 50; i++) {
    try {
      return await (await fetch(url)).json();
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  throw new Error(`Chrome did not open its debugging port at ${url}`);
}

const target = (await json(`http://127.0.0.1:${port}/json/list`)).find((t) => t.type === "page");
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve) => socket.addEventListener("open", resolve, { once: true }));
let nextId = 0;
const pending = new Map();
socket.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message);
    pending.delete(message.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
    socket.send(JSON.stringify({ id, method, params }));
  });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await send("Page.enable");
await send("Runtime.enable");
mkdirSync(outDir, { recursive: true });
const sessions = {};

async function sessionFor(subject, clientId) {
  const key = `${subject}:${clientId}`;
  sessions[key] ??= await tokenFor(api, subject, clientId).then((accessToken) => ({
    accessToken,
    refreshToken: "local",
    expiresAt: Date.now() + 50 * 60_000,
  }));
  return sessions[key];
}

async function signInAs(origin, subject) {
  // The operator signs in with the operator pool's stand-in, in a session of its own (task OPS-1).
  const operator = subject === demo.operator;
  const app = operator ? "admin-web-operator" : origin === admin ? "admin-web" : "client-web";
  await send("Page.navigate", { url: `${origin}/login` });
  await sleep(1500);
  const clientId = operator ? "local-operator-web" : `local-${app}`;
  const value = subject ? JSON.stringify(await sessionFor(subject, clientId)) : null;
  await send("Runtime.evaluate", {
    expression: value
      ? `localStorage.setItem("promarket.${app}.session", ${JSON.stringify(value)})`
      : `localStorage.removeItem("promarket.${app}.session")`,
  });
}

for (const width of [360, 1280]) {
  await send("Emulation.setDeviceMetricsOverride", {
    width,
    height: width === 360 ? 780 : 860,
    deviceScaleFactor: 1,
    mobile: width === 360,
  });
  for (const [name, origin, path, subject] of shots) {
    if (origin !== api) await signInAs(origin, subject);
    await send("Page.navigate", { url: origin + path });
    await sleep(3500);
    const { data } = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    writeFileSync(join(outDir, `${name}-${width}.png`), Buffer.from(data, "base64"));
    const text = await send("Runtime.evaluate", {
      expression: "document.body.innerText.slice(0, 160).replace(/\\s+/g, ' ')",
      returnByValue: true,
    });
    // D15: nothing may widen the page past the screen (a phone would scroll sideways).
    const wide = await send("Runtime.evaluate", {
      expression: "document.documentElement.scrollWidth",
      returnByValue: true,
    });
    const overflow = wide.result.value > width ? `  !! ${wide.result.value} px wide at ${width} px` : "";
    console.log(`${name}-${width}: ${text.result.value}${overflow}`);
  }
}

socket.close();
browser.kill();
await sleep(300);
rmSync(profile, { recursive: true, force: true });
