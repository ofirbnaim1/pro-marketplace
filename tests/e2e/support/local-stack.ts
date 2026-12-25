import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { e2eRoot, stackDir } from "./env";

/**
 * The local stack from `pnpm dev:all` (docs/local-run/README.md): its API, the two apps and the fictional demo people
 * of tools/local/seed-demo-activity.mjs. No AWS, no Cognito, no password: the local sign-in page hands out tokens.
 */
export const localApi = process.env.E2E_API_URL ?? `http://localhost:${process.env.PROMARKET_API_PORT ?? 5080}`;
export const localClient =
  process.env.E2E_CLIENT_URL ?? `http://localhost:${process.env.PROMARKET_CLIENT_PORT ?? 5174}`;
export const localAdmin = process.env.E2E_ADMIN_URL ?? `http://localhost:${process.env.PROMARKET_ADMIN_PORT ?? 5173}`;

export const demo = {
  customer: "local-demo-customer",
  pro: "local-demo-pro",
  pro2: "local-demo-pro-2",
  operator: "local-demo-operator",
  business: "demo-kor-hasharon",
  business2: "demo-kesher-hashmal",
} as const;

/**
 * `demo-state.json` of the stack (the open review link): `PROMARKET_LOCAL_DIR` when set, else `.local` of
 * `pnpm dev:all`, else `tests/e2e/.stack` of the journeys' stack; empty when the stack runs elsewhere.
 */
export function demoState(): { reviewLink?: string } {
  const folders = [process.env.PROMARKET_LOCAL_DIR, join(e2eRoot, "..", "..", ".local"), stackDir];
  const path = folders.map((folder) => folder && join(folder, "demo-state.json")).find((p) => p && existsSync(p));
  return path ? (JSON.parse(readFileSync(path, "utf8")) as { reviewLink?: string }) : {};
}

/** Whether the local API answers with its local sign-in page; the a11y specs skip otherwise. */
export async function localStackUp(): Promise<boolean> {
  try {
    const response = await fetch(`${localApi}/api/v1/health`);
    return response.ok;
  } catch {
    return false;
  }
}

const tokens = new Map<string, string>();

/** Signs in on the local sign-in page the way tools/local/seed-demo-activity.mjs does and returns an access token. */
export async function localToken(
  subject: string,
  clientId: "local-client-web" | "local-admin-web" | "local-operator-web",
): Promise<string> {
  const key = `${subject}:${clientId}`;
  const known = tokens.get(key);
  if (known) return known;
  const redirectUri = "http://localhost/a11y-callback";
  const choose = new URL(`${localApi}/local-auth/choose`);
  choose.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    state: "a11y",
    user: subject,
  }).toString();
  const chosen = await fetch(choose, { redirect: "manual" });
  const location = chosen.headers.get("location");
  if (!location) throw new Error(`local sign-in for ${subject} answered ${chosen.status}`);
  const code = new URL(location).searchParams.get("code") ?? "";
  const response = await fetch(`${localApi}/local-auth/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: clientId,
      code,
      redirect_uri: redirectUri,
    }),
  });
  if (!response.ok) throw new Error(`token for ${subject}: ${response.status}`);
  const token = ((await response.json()) as { access_token: string }).access_token;
  tokens.set(key, token);
  return token;
}

/** Puts a session for `subject` (or none) into the app's storage, the way the app keeps it after its own sign-in. */
export async function signInLocally(page: Page, origin: string, subject: string | null): Promise<void> {
  // The operator signs in with the operator pool's stand-in, in a session of its own (task OPS-1).
  const operator = subject === demo.operator;
  const app = operator ? "admin-web-operator" : origin === localAdmin ? "admin-web" : "client-web";
  const session = subject
    ? JSON.stringify({
        accessToken: await localToken(
          subject,
          operator ? "local-operator-web" : app === "admin-web" ? "local-admin-web" : "local-client-web",
        ),
        refreshToken: "local",
        expiresAt: Date.now() + 50 * 60_000,
      })
    : null;
  // A static file of the app's origin, not a screen: nothing redirects while the session is written.
  await page.goto(`${origin}/favicon.svg`);
  await page.evaluate(([key, value]) => (value ? localStorage.setItem(key!, value) : localStorage.removeItem(key!)), [
    `promarket.${app}.session`,
    session,
  ] as const);
}
