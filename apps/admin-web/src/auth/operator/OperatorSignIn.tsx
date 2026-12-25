import type { AuthClient } from "@promarket/api-client/auth";
import { createContext, useContext, type ReactNode } from "react";
import { Outlet } from "react-router";
import { ApiProvider } from "../../api/ApiProvider";
import { AuthProvider } from "../AuthProvider";

interface OperatorSignIn {
  /** The operator pool's client; null when the environment has no operator pool configured. */
  client: AuthClient | null;
  apiUrl: string;
  fetch?: typeof globalThis.fetch;
}

const OperatorSignInContext = createContext<OperatorSignIn>({ client: null, apiUrl: "" });

export function OperatorSignInProvider({ children, ...value }: OperatorSignIn & { children: ReactNode }) {
  return <OperatorSignInContext.Provider value={value}>{children}</OperatorSignInContext.Provider>;
}

/**
 * Every `/operator/*` route (task OPS-1). Inside it `useAuth()` is the operator's own session (the operator pool,
 * ADR-0023) and `useApi()` sends only that session's token, and only to `/api/v1/platform/*`. The console's session
 * (the customer pool) never reaches these screens, and their token never reaches the console's routes.
 */
export function OperatorRoot() {
  const { client, apiUrl, fetch } = useContext(OperatorSignInContext);
  return (
    <AuthProvider client={client}>
      <ApiProvider baseUrl={apiUrl} auth={client} fetch={fetch} scope="operator">
        <Outlet />
      </ApiProvider>
    </AuthProvider>
  );
}

/** Where an operator goes after signing in: an operator screen, never the console, the callback or another site. */
export function safeOperatorReturnTo(path: string | null): string {
  if (!path) return "/operator";
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(path)) return "/operator";
  const screen = /^\/operator\/[a-z0-9/-]*(\?[^#]*)?$/i.test(path);
  return screen && !path.startsWith("/operator/auth/") && !path.startsWith("/operator/login") ? path : "/operator";
}
