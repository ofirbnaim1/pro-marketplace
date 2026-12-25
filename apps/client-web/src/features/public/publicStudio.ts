// A business's public page, for a visitor who is not a member yet (docs/37 section 4). Every read is public and
// carries no person data (S-B); joining needs a signed-in caller with a verified email (S-D).
import { useMutation, useQuery } from "@tanstack/react-query";
import { ProMarketApiError, unwrap, type Schemas, type ProMarketClient } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";
import { currentSource } from "./source";

export type PublicStudio = Schemas["PublicStudio"];

/** A 4xx will not change on a retry; a network error or a 5xx might. */
const retryOnce = (failures: number, error: unknown) =>
  failures < 1 && !(error instanceof ProMarketApiError && error.status < 500);

export const isNotFound = (error: unknown) => error instanceof ProMarketApiError && error.status === 404;

const publicKeys = {
  studio: (slug: string) => ["public-studio", slug] as const,
};

export function usePublicStudio(slug: string) {
  const api = useApi();
  return useQuery({
    queryKey: publicKeys.studio(slug),
    queryFn: () => unwrap(api.GET("/api/v1/public/studios/{slug}", { params: { path: { slug } } })),
    staleTime: 5 * 60_000,
    retry: retryOnce,
  });
}

/** Joins the business as a member, with the first-touch source; joining twice is harmless (`created: false`). */
export function useJoinStudio(slug: string) {
  const api = useApi();
  return useMutation({ mutationFn: () => joinStudio(api, slug) });
}

/** The join itself; `headers` carries a token the app has not adopted yet (the sheet's own sign-up). */
export function joinStudio(api: ProMarketClient, slug: string, headers?: Record<string, string>) {
  return unwrap(
    api.POST("/api/v1/public/studios/{slug}/join", {
      params: { path: { slug } },
      body: { src: currentSource() },
      headers,
    }),
  );
}
