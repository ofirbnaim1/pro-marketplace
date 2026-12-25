// Counting a business page's visits for the owner's monthly report (GROW-1). The beacon is a separate POST because the
// edge caches the page's GET reads. It carries nothing about the visitor, is sent once per page and browser session,
// never for the business's own staff when the app already knows them, and never blocks or breaks the page.
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { ProMarketClient } from "@promarket/api-client";
import { meKey, type Me } from "../../account/account";
import { useApi } from "../../api/ApiProvider";

export type BeaconEvent = "view" | "contact";

const sentKey = (slug: string, event: BeaconEvent) => `promarket.beacon.${event}.${slug}`;

/** True when this browser session already counted the event for the page; counting it now otherwise. */
function alreadySent(slug: string, event: BeaconEvent): boolean {
  try {
    if (sessionStorage.getItem(sentKey(slug, event))) return true;
    sessionStorage.setItem(sentKey(slug, event), "1");
    return false;
  } catch {
    // Storage is blocked (private mode): count once per page load rather than on every render.
    return false;
  }
}

/** Fire and forget: a failure, a 429 or a slow answer changes nothing for the visitor. */
export function sendBeacon(api: ProMarketClient, slug: string, event: BeaconEvent, me?: Me): void {
  if (me?.memberships.some((m) => m.status === "active" && m.organization.slug === slug)) return;
  if (alreadySent(slug, event)) return;
  void Promise.resolve(
    api.POST("/api/v1/public/businesses/{slug}/view", { params: { path: { slug }, query: { event } } }),
  ).catch(() => undefined);
}

/** Counts the event once the page is on screen; `enabled` is false until the business is known to be published. */
export function useBusinessBeacon(slug: string, event: BeaconEvent, enabled: boolean) {
  const api = useApi();
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    sendBeacon(api, slug, event, queryClient.getQueryData<Me>(meKey));
  }, [api, queryClient, slug, event, enabled]);
}
