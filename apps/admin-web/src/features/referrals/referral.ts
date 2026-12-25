import { useQuery } from "@tanstack/react-query";
import { unwrap, type Schemas } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";
import type { ChipTone } from "../../shared/design-system";

export type ReferralOverview = Schemas["ReferralOverview"];
export type ReferralStatus = Schemas["ReferralInvite"]["status"];

/** The code of the invite link the visitor came with, kept until they open a business (GROW-2). */
export const referralStorageKey = "promarket.referral";

/** A kept code is dropped after this long: an old link is not a reason to credit someone months later. */
const keepFor = 30 * 24 * 60 * 60 * 1000;

/** The same shape the API accepts: 6 to 12 capital letters and digits. */
const codePattern = /^[A-Z0-9]{6,12}$/;

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    // Storage blocked (private mode, policy): the referral is simply not kept.
    return null;
  }
}

/** The `ref` of a query string as a code, or null when it is missing or cannot be one. */
export function codeFromSearch(search: string): string | null {
  const code = new URLSearchParams(search).get("ref")?.trim().toUpperCase();
  return code && codePattern.test(code) ? code : null;
}

/**
 * Keeps `?ref=CODE` of the address for later: the visitor goes through sign-in (a redirect to the identity provider
 * and back) before they open a business, so the code is stored, not carried in the address. A newer link replaces
 * an older one.
 */
export function captureReferral(search: string): void {
  const code = codeFromSearch(search);
  if (!code) return;
  try {
    storage()?.setItem(referralStorageKey, JSON.stringify({ code, at: Date.now() }));
  } catch {
    // Quota or policy: nothing to keep.
  }
}

/** The kept code, or null when none was kept or it is too old. */
export function readReferral(): string | null {
  try {
    const raw = storage()?.getItem(referralStorageKey);
    if (!raw) return null;
    const kept = JSON.parse(raw) as { code?: unknown; at?: unknown };
    if (typeof kept.code !== "string" || typeof kept.at !== "number") return null;
    return Date.now() - kept.at <= keepFor && codePattern.test(kept.code) ? kept.code : null;
  } catch {
    return null;
  }
}

export function clearReferral(): void {
  try {
    storage()?.removeItem(referralStorageKey);
  } catch {
    // Nothing to clear.
  }
}

/** The link a professional shares: the console's address with their code. */
export const referralLink = (origin: string, code: string) => `${origin}/?ref=${code}`;

/** The prefilled WhatsApp text (wa.me), Hebrew, with the link at the end so it stays clickable. */
export const referralMessage = (link: string) =>
  `היי, אני עובד עם ProMarket: לקוחות מוצאים אותי לפי מקצוע ועיר, בלי עמלות על העבודות. אפשר להצטרף מהקישור, ואחרי התשלום הראשון מקבלים חודש חינם: ${link}`;

export const whatsAppShareLink = (message: string) => `https://wa.me/?text=${encodeURIComponent(message)}`;

export const statusLabels: Record<ReferralStatus, string> = {
  joined: "הצטרף",
  paid: "שילם",
  credited: "קיבלתם חודש חינם",
};

export const statusTones: Record<ReferralStatus, ChipTone> = {
  joined: "neutral",
  paid: "info",
  credited: "success",
};

export function useReferrals(organizationId: string) {
  const api = useApi();
  return useQuery({
    queryKey: ["referrals", organizationId],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/organizations/{organizationId}/billing/referrals", {
          params: { path: { organizationId } },
        }),
      ),
    staleTime: 30_000,
  });
}
