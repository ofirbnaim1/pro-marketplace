import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AuthClient } from "@promarket/api-client/auth";
import { Suspense, useEffect, useState } from "react";
import { RouterProvider, type createBrowserRouter } from "react-router";
import { ApiProvider } from "../api/ApiProvider";
import { AuthProvider } from "../auth/AuthProvider";
import { captureReferral } from "../features/referrals/referral";
import { ToastProvider } from "../shared/design-system";
import { ScreenSkeleton } from "./lazyScreen";
import { SiteFooter, SkipLink } from "../shared/SiteChrome";

type Router = ReturnType<typeof createBrowserRouter>;

export interface AppProps {
  router: Router;
  /** Null when sign-in is not configured: /login then shows a setup message. */
  auth: AuthClient | null;
  /** API origin; `""` for the same origin. */
  apiUrl?: string;
  /** Tests pass a stub for the API. */
  fetch?: typeof globalThis.fetch;
  /** Tests pass one to look into the cache. */
  queryClient?: QueryClient;
}

export function App({ router, auth, apiUrl = "", fetch, queryClient: given }: AppProps) {
  const [queryClient] = useState(() => given ?? new QueryClient({ defaultOptions: { queries: { retry: 1 } } }));

  // `?ref=CODE` on any address is kept before sign-in sends the visitor away and back (GROW-2).
  useEffect(() => {
    captureReferral(router.state.location.search);
    return router.subscribe((state) => captureReferral(state.location.search));
  }, [router]);

  return (
    <AuthProvider client={auth}>
      <ApiProvider baseUrl={apiUrl} auth={auth} fetch={fetch}>
        <QueryClientProvider client={queryClient}>
          <ToastProvider>
            <SkipLink />
            {/* The pages outside the console (sign-in, invitation, studio choice) load as chunks too. */}
            <Suspense fallback={<ScreenSkeleton />}>
              <RouterProvider router={router} />
            </Suspense>
            <SiteFooter />
          </ToastProvider>
        </QueryClientProvider>
      </ApiProvider>
    </AuthProvider>
  );
}
