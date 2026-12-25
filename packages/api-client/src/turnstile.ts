/**
 * Cloudflare Turnstile for the abuse-prone forms (OPS-1). `getTurnstileToken` loads Cloudflare's script once, runs an
 * invisible check (the widget shows itself only when Cloudflare wants an interaction) and answers a single-use token,
 * which the form sends in the `X-Turnstile-Token` header. The API checks it with Siteverify; this file decides nothing.
 *
 * No site key: the token is "" in local development (the local API has no secret and skips the check), and an error in
 * any other build, so a production build that forgot its key says so instead of calling an API that would refuse it.
 */
export const TURNSTILE_HEADER = "X-Turnstile-Token";

export type TurnstileErrorCode = "unconfigured" | "load" | "timeout" | "failed";

export class TurnstileError extends Error {
  constructor(readonly code: TurnstileErrorCode) {
    super(`turnstile.${code}`);
    this.name = "TurnstileError";
  }
}

/** The part of Cloudflare's `window.turnstile` this file uses. */
export interface TurnstileApi {
  render(container: HTMLElement, options: Record<string, unknown>): string;
  remove(widgetId: string): void;
}

export interface TurnstileOptions {
  /** `VITE_TURNSTILE_SITE_KEY`; public by design. */
  siteKey?: string;
  /** Local development: with no site key, answer "" instead of failing. */
  local?: boolean;
  /** Milliseconds before giving up; a person may need to tick a box. Default 60 s. */
  timeoutMs?: number;
  /** For tests: the widget API, instead of Cloudflare's script. */
  api?: TurnstileApi;
}

// The script's address is Cloudflare's, documented, and fixed.
const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let scriptPromise: Promise<TurnstileApi> | null = null;

function loadScript(): Promise<TurnstileApi> {
  const existing = (globalThis as { turnstile?: TurnstileApi }).turnstile;
  if (existing) return Promise.resolve(existing);
  scriptPromise ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => {
      const api = (globalThis as { turnstile?: TurnstileApi }).turnstile;
      if (api) resolve(api);
      else reject(new TurnstileError("load"));
    };
    script.onerror = () => reject(new TurnstileError("load"));
    document.head.appendChild(script);
  }).catch((error: unknown) => {
    scriptPromise = null;
    throw error instanceof TurnstileError ? error : new TurnstileError("load");
  });
  return scriptPromise;
}

export async function getTurnstileToken(options: TurnstileOptions): Promise<string> {
  const siteKey = options.siteKey?.trim();
  if (!siteKey) {
    if (options.local) return "";
    throw new TurnstileError("unconfigured");
  }

  const api = options.api ?? (await loadScript());
  // A corner of the screen, above everything: Cloudflare shows the widget there only when it needs a click.
  const container = document.createElement("div");
  container.dataset.turnstileHost = "";
  container.style.cssText =
    "position:fixed;inset-block-end:16px;inset-inline:0;display:flex;justify-content:center;z-index:2147483000;";
  document.body.appendChild(container);

  return new Promise<string>((resolve, reject) => {
    let widgetId: string | null = null;
    const finish = (settle: () => void) => {
      clearTimeout(timer);
      if (widgetId !== null) {
        try {
          api.remove(widgetId);
        } catch {
          // The widget is already gone.
        }
      }
      container.remove();
      settle();
    };
    const timer = setTimeout(() => finish(() => reject(new TurnstileError("timeout"))), options.timeoutMs ?? 60_000);
    try {
      widgetId = api.render(container, {
        sitekey: siteKey,
        appearance: "interaction-only",
        callback: (token: string) => finish(() => resolve(token)),
        "error-callback": () => finish(() => reject(new TurnstileError("failed"))),
        "timeout-callback": () => finish(() => reject(new TurnstileError("timeout"))),
      });
    } catch {
      finish(() => reject(new TurnstileError("failed")));
    }
  });
}
