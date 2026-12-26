import createClient, { type Middleware } from "openapi-fetch";
import type { components, paths } from "./generated/schema";

export type Problem = components["schemas"]["Problem"];

export interface ProMarketClientOptions {
  /** API origin, e.g. `https://api.example.com`, or `""` for the same origin. */
  baseUrl: string;
  /** The Cognito access token, or null when signed out. Called before every request. */
  getAccessToken: () => string | null | Promise<string | null>;
  /**
   * Behind CloudFront the token goes in `X-ProMarket-Authorization`, because CloudFront's
   * origin access control replaces `Authorization` (contract, "Tokens").
   */
  authHeader?: "Authorization" | "X-ProMarket-Authorization";
  fetch?: typeof globalThis.fetch;
}

/** An error response from the API, parsed from Problem Details. */
export class ProMarketApiError extends Error {
  readonly status: number;
  /** The stable code, e.g. `invitation.not_found`; `http.<status>` when the body was not Problem Details. */
  readonly code: string;
  readonly problem: Problem | null;
  readonly correlationId: string | null;
  /** Seconds to wait, from `Retry-After` on a 429. */
  readonly retryAfterSeconds: number | null;

  constructor(response: Response, body: unknown) {
    const problem = isProblem(body) ? body : null;
    super(problem?.detail ?? problem?.title ?? `HTTP ${response.status}`);
    this.name = "ProMarketApiError";
    this.status = response.status;
    this.code = problem?.code ?? `http.${response.status}`;
    this.problem = problem;
    this.correlationId = problem?.correlationId ?? response.headers.get("X-Correlation-Id");
    const retryAfter = Number(response.headers.get("Retry-After"));
    this.retryAfterSeconds = response.headers.has("Retry-After") && Number.isFinite(retryAfter) ? retryAfter : null;
  }
}

export function isProblem(body: unknown): body is Problem {
  return (
    typeof body === "object" &&
    body !== null &&
    typeof (body as Problem).code === "string" &&
    typeof (body as Problem).status === "number"
  );
}

/**
 * A random UUID v4. `crypto.randomUUID` exists only on secure origins (https, localhost) and from Safari 15.4, so a
 * phone opening a dev server by its LAN address, or an older iPhone, gets one built from `getRandomValues` instead.
 */
export function newCorrelationId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function createProMarketClient(options: ProMarketClientOptions) {
  const client = createClient<paths>({ baseUrl: options.baseUrl, fetch: options.fetch });
  const authHeader = options.authHeader ?? "Authorization";

  const headers: Middleware = {
    async onRequest({ request }) {
      const token = await options.getAccessToken();
      if (token) request.headers.set(authHeader, `Bearer ${token}`);
      if (!request.headers.has("X-Correlation-Id")) request.headers.set("X-Correlation-Id", newCorrelationId());
      return request;
    },
  };
  client.use(headers);
  return client;
}

export type ProMarketClient = ReturnType<typeof createProMarketClient>;

/**
 * Unwraps an openapi-fetch result: returns `data`, or throws `ProMarketApiError`.
 * Use it inside TanStack Query functions so failures reach the query's error state.
 */
export async function unwrap<T>(call: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  const { data, error, response } = await call;
  if (!response.ok) throw new ProMarketApiError(response, error);
  return data as T;
}
