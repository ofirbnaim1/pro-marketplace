import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { unwrap, type Schemas } from "@promarket/api-client";
import { useApi } from "../api/ApiProvider";

export type WhatsAppConsent = Schemas["WhatsAppConsent"];

export const whatsAppConsentKey = ["me", "whatsapp-consent"] as const;

/**
 * The account's WhatsApp opt-in (docs/56 section 2.1, task M-7). `available` is false where the environment sends no
 * WhatsApp; the app then offers nothing.
 */
export function useWhatsAppConsent(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: whatsAppConsentKey,
    queryFn: () => unwrap(api.GET("/api/v1/me/whatsapp-consent")),
    enabled,
  });
}

export function useSaveWhatsAppConsent() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: ["me", "whatsapp-consent.update"],
    mutationFn: (granted: boolean) =>
      unwrap(api.PUT("/api/v1/me/whatsapp-consent", { body: { granted, source: "customer_settings" } })),
    onSuccess: (saved) => queryClient.setQueryData(whatsAppConsentKey, saved),
  });
}
