import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AuthClient } from "@promarket/api-client/auth";
import { Suspense, useState } from "react";
import { RouterProvider, type createBrowserRouter } from "react-router";
import { ApiProvider } from "../api/ApiProvider";
import { AuthProvider } from "../auth/AuthProvider";
import { OperatorSignInProvider } from "../auth/operator/OperatorSignIn";
import { ToastProvider } from "../shared/design-system";
import { ScreenSkeleton } from "./lazyScreen";
import { SiteFooter, SkipLink } from "../shared/SiteChrome";

type Router = ReturnType<typeof createBrowserRouter>;

export interface AppProps {
  router: Router;
  /** Null when sign-in is not configured: /login then shows a setup message. */
  auth: AuthClient | null;
  /** The ProMarket team's own sign-in (the operator pool, task OPS-1); null when not configured. */
  operatorAuth?: AuthClient | null;
  /** API origin; `""` for the same origin. */
  apiUrl?: string;
  /** Tests pass a stub for the API. */
  fetch?: typeof globalThis.fetch;
  /** Tests pass one to look into the cache. */
  queryClient?: QueryClient;
}

export function App({ router, auth, operatorAuth = null, apiUrl = "", fetch, queryClient: given }: AppProps) {
  const [queryClient] = useState(() => given ?? new QueryClient({ defaultOptions: { queries: { retry: 1 } } }));

  return (
    <AuthProvider client={auth}>
      <ApiProvider baseUrl={apiUrl} auth={auth} fetch={fetch} scope="console">
        <OperatorSignInProvider client={operatorAuth} apiUrl={apiUrl} fetch={fetch}>
          <QueryClientProvider client={queryClient}>
            <ToastProvider>
              <SkipLink />
              {/* The pages outside the console (sign-in, invitation, studio choice) load as chunks too. */}
              <div className="tp-site-body">
                <Suspense fallback={<ScreenSkeleton />}>
                  <RouterProvider router={router} />
                </Suspense>
              </div>
              <SiteFooter />
            </ToastProvider>
          </QueryClientProvider>
        </OperatorSignInProvider>
      </ApiProvider>
    </AuthProvider>
  );
}
