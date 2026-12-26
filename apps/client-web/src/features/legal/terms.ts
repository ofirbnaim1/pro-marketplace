import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { unwrap, type Schemas } from "@promarket/api-client";
import { legalVersion } from "@promarket/legal/gate";
import { useApi } from "../../api/ApiProvider";

export type TermsStatus = Schemas["TermsStatus"];

export const termsKey = ["me", "terms"] as const;

/** The current terms version and whether the signed-in account accepted it (task LEGAL-1). */
export function useTermsStatus(enabled: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: termsKey,
    queryFn: () => unwrap(api.GET("/api/v1/me/terms")),
    enabled,
    staleTime: Infinity,
    retry: false,
  });
}

/** Accepts the version this build shows; the API refuses another one (409 `terms.version_outdated`). */
export function useAcceptTerms() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      unwrap(api.POST("/api/v1/me/terms/accept", { body: { version: legalVersion.version, app: "client_web" } })),
    onSuccess: (status) => queryClient.setQueryData(termsKey, status),
  });
}
