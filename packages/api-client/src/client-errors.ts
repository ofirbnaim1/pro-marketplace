/**
 * The apps' own error reporter (PERF-1, docs/19 section 6): uncaught errors and unhandled promise rejections go to
 * `POST /api/v1/public/client-errors`, which scrubs them and writes one line to the API's log. No error service, no
 * cookie, no account id. Limited here to five reports a page load, one per distinct message, and nothing while
 * offline; the API limits each address to 30 an hour. A report never throws and never retries.
 */

export type ClientApp = "client-web" | "admin-web";

export interface ClientErrorReporterOptions {
  /** The API origin, "" for same-origin (the apps' `config.apiUrl`). */
  apiUrl: string;
  app: ClientApp;
  /** The build's name, if the build has one. */
  release?: string;
  /** At most this many reports a page load (default 5). */
  maxReports?: number;
  /** Injectable for tests. */
  target?: Pick<Window, "addEventListener" | "location"> & { navigator?: Pick<Navigator, "onLine"> };
  send?: (url: string, body: string) => void;
}

export interface ClientErrorReport {
  app: ClientApp;
  kind: "error" | "unhandledrejection";
  message: string | null;
  source: string | null;
  line: number | null;
  column: number | null;
  path: string | null;
  release: string | null;
}

const MAX_TEXT = 500;

/** The text of a thrown value, cut short; never its properties (an error object can carry a request's body). */
export function messageOf(value: unknown): string | null {
  let text: string | null = null;
  if (value instanceof Error) text = `${value.name}: ${value.message}`;
  else if (typeof value === "string") text = value;
  else if (value !== undefined && value !== null) text = Object.prototype.toString.call(value);
  return text === null ? null : text.slice(0, MAX_TEXT);
}

/** An address without its query and fragment, which may carry a token (a review link, a sign-in code). */
export function withoutQuery(address: string | null | undefined): string | null {
  if (!address) return null;
  return address.replace(/[?#].*$/, "").slice(0, MAX_TEXT);
}

function defaultSend(url: string, body: string): void {
  try {
    void fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      keepalive: true,
      credentials: "omit",
    }).catch(() => undefined);
  } catch {
    // Reporting must never become an error of its own.
  }
}

/** Starts listening; answers a function that stops. Call once, before the first render. */
export function installClientErrorReporter(options: ClientErrorReporterOptions): () => void {
  const target = options.target ?? window;
  const send = options.send ?? defaultSend;
  const max = options.maxReports ?? 5;
  const url = `${options.apiUrl.replace(/\/+$/, "")}/api/v1/public/client-errors`;
  const seen = new Set<string>();
  let sent = 0;
  let active = true;

  const report = (partial: Omit<ClientErrorReport, "app" | "path" | "release">) => {
    if (!active || sent >= max) return;
    if (target.navigator && target.navigator.onLine === false) return;
    const key = `${partial.kind}|${partial.message}|${partial.source}|${partial.line}`;
    if (seen.has(key)) return;
    seen.add(key);
    sent++;
    const body: ClientErrorReport = {
      app: options.app,
      path: withoutQuery(target.location.pathname),
      release: options.release ?? null,
      ...partial,
    };
    send(url, JSON.stringify(body));
  };

  const onError = (event: Event) => {
    const e = event as ErrorEvent;
    // A failed <img> or <script> fires a plain Event with no message: not an error of the app's code.
    if (typeof e.message !== "string" && !e.error) return;
    report({
      kind: "error",
      message: messageOf(e.error ?? e.message),
      source: withoutQuery(e.filename),
      line: Number.isInteger(e.lineno) ? e.lineno : null,
      column: Number.isInteger(e.colno) ? e.colno : null,
    });
  };
  const onRejection = (event: Event) => {
    report({
      kind: "unhandledrejection",
      message: messageOf((event as PromiseRejectionEvent).reason),
      source: null,
      line: null,
      column: null,
    });
  };

  target.addEventListener("error", onError);
  target.addEventListener("unhandledrejection", onRejection);
  return () => {
    active = false;
  };
}
