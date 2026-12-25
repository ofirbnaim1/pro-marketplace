import { createProMarketClient, isProblem, type ProMarketClient } from "@promarket/api-client";
import type { AuthClient } from "@promarket/api-client/auth";
import { createContext, useContext, useState, type ReactNode } from "react";

const ApiContext = createContext<ProMarketClient | null>(null);

export interface ApiProviderProps {
  /** API origin; `""` for the same origin. */
  baseUrl: string;
  auth: AuthClient | null;
  /**
   * Whose session this client carries (task OPS-1). `console` (the customer pool) never calls `/api/v1/platform/*`;
   * `operator` (the operator pool, ADR-0023) calls nothing else. A request outside the scope is answered here with
   * 401 `auth.wrong_sign_in` and never leaves the browser, so neither token reaches the other's routes.
   */
  scope?: "console" | "operator";
  /** Tests pass a stub. */
  fetch?: typeof globalThis.fetch;
  children: ReactNode;
}

const platformPrefix = "/api/v1/platform/";

/** The typed ProMarket API client, carrying the signed-in user's access token. */
export function ApiProvider({ baseUrl, auth, scope = "console", fetch, children }: ApiProviderProps) {
  const [client] = useState(() => {
    const api = createProMarketClient({ baseUrl, fetch, getAccessToken: () => auth?.getAccessToken() ?? null });
    api.use({
      onRequest({ request }) {
        const platform = new URL(request.url).pathname.startsWith(platformPrefix);
        if (platform !== (scope === "operator")) return wrongSignIn();
        return undefined;
      },
      async onResponse({ request, response }) {
        // A token the API rejects is no use any more: sign out locally so the routes send the user to sign in again
        // (for the operator, back to /operator/login with "the session ended"). Not for a request that went without
        // a token, and not when the API asks for a fresh sign-in for one privileged action (auth.step_up_required,
        // docs/27 section 3.6): that keeps the session.
        const sentToken = request.headers.has("Authorization") || request.headers.has("X-ProMarket-Authorization");
        if (response.status === 401 && sentToken && (await problemCode(response)) !== "auth.step_up_required")
          auth?.forget();
        return response;
      },
    });
    return api;
  });
  return <ApiContext.Provider value={client}>{children}</ApiContext.Provider>;
}

function wrongSignIn(): Response {
  const problem = {
    type: "about:blank",
    title: "Wrong sign-in for this route",
    status: 401,
    code: "auth.wrong_sign_in",
    detail: "The console's sign-in never calls the operator's routes, and the operator's calls nothing else.",
  };
  return new Response(JSON.stringify(problem), {
    status: 401,
    headers: { "Content-Type": "application/problem+json" },
  });
}

async function problemCode(response: Response): Promise<string | null> {
  try {
    const body: unknown = await response.clone().json();
    return isProblem(body) ? body.code : null;
  } catch {
    return null;
  }
}

export function useApi(): ProMarketClient {
  const client = useContext(ApiContext);
  if (!client) throw new Error("useApi needs an <ApiProvider>");
  return client;
}
