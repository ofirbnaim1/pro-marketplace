// A customer's saved businesses (task FAV-1, docs/52 section 7): the hearts on cards and pages and the list at
// `/me/favorites`. The list is the account's own. A visitor who taps a heart is sent to sign in, and the save completes
// right after (`PendingFavorite`).
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { ProMarketApiError, unwrap, type ProMarketClient } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";
import { meQuery } from "../../account/account";
import { useAuth } from "../../auth/AuthProvider";

export const favoriteSlugsKey = ["favorite-slugs"] as const;
export const favoritesKey = ["favorites"] as const;

/** The first read after signing up creates the account (POST /session); a favorite is the account's, so it comes first. */
const ensureAccount = (queryClient: QueryClient, api: ProMarketClient) => queryClient.fetchQuery(meQuery(api));

const retryOnce = (failures: number, error: unknown) =>
  failures < 1 && !(error instanceof ProMarketApiError && error.status < 500);

/** The slugs the signed-in customer saved; nothing is read for a visitor. */
export function useFavoriteSlugs() {
  const api = useApi();
  const queryClient = useQueryClient();
  const { isSignedIn } = useAuth();
  return useQuery({
    queryKey: favoriteSlugsKey,
    queryFn: async () => {
      await ensureAccount(queryClient, api);
      return (await unwrap(api.GET("/api/v1/me/favorites/slugs"))).items;
    },
    enabled: isSignedIn,
    staleTime: 60_000,
    retry: retryOnce,
  });
}

/** The saved businesses that are still listed, newest saved first. */
export function useFavorites() {
  const api = useApi();
  return useQuery({
    queryKey: favoritesKey,
    queryFn: async () => (await unwrap(api.GET("/api/v1/me/favorites"))).items,
    staleTime: 0,
    retry: retryOnce,
  });
}

/** Saves or removes one business; the heart changes at once and goes back if the API refuses. */
export function useSetFavorite() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ slug, saved }: { slug: string; saved: boolean }) => {
      await ensureAccount(queryClient, api);
      const params = { params: { path: { slug } } };
      await unwrap(
        saved ? api.PUT("/api/v1/me/favorites/{slug}", params) : api.DELETE("/api/v1/me/favorites/{slug}", params),
      );
    },
    onMutate: async ({ slug, saved }) => {
      await queryClient.cancelQueries({ queryKey: favoriteSlugsKey });
      const before = queryClient.getQueryData<string[]>(favoriteSlugsKey);
      queryClient.setQueryData<string[]>(favoriteSlugsKey, (current = []) =>
        saved ? [slug, ...current.filter((item) => item !== slug)] : current.filter((item) => item !== slug),
      );
      return { before };
    },
    onError: (_error, _variables, context) => {
      if (context?.before) queryClient.setQueryData(favoriteSlugsKey, context.before);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: favoriteSlugsKey });
      void queryClient.invalidateQueries({ queryKey: favoritesKey });
    },
  });
}

const PENDING_KEY = "promarket.pending-favorite";

/** Remembers the business a visitor wanted to save while they sign in (session storage: gone with the tab). */
export function rememberPendingFavorite(slug: string): void {
  try {
    window.sessionStorage.setItem(PENDING_KEY, slug);
  } catch {
    // Storage blocked: the visitor taps the heart again after signing in.
  }
}

export function takePendingFavorite(): string | null {
  try {
    const slug = window.sessionStorage.getItem(PENDING_KEY);
    window.sessionStorage.removeItem(PENDING_KEY);
    return slug;
  } catch {
    return null;
  }
}

export function hasPendingFavorite(): boolean {
  try {
    return window.sessionStorage.getItem(PENDING_KEY) !== null;
  } catch {
    return false;
  }
}
