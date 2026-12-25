import { getTurnstileToken } from "@promarket/api-client";

/**
 * A fresh Cloudflare Turnstile token for one submit of an abuse-prone form (OPS-1). The site key is public
 * (`VITE_TURNSTILE_SITE_KEY`); without it, local development gets "" and the local API skips the check.
 */
export function turnstileToken(): Promise<string> {
  return getTurnstileToken({ siteKey: import.meta.env.VITE_TURNSTILE_SITE_KEY, local: import.meta.env.DEV });
}

/** The `params.header` of an openapi-fetch call that needs the token. */
export async function turnstileParams(): Promise<{ header: { "X-Turnstile-Token": string | undefined } }> {
  return { header: { "X-Turnstile-Token": (await turnstileToken()) || undefined } };
}
