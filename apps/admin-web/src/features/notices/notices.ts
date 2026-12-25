import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { unwrap, type Schemas } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";

export type Notice = Schemas["InboxItem"];

const noticesKey = (organizationId: string) => ["console-notices", organizationId] as const;

/**
 * The signed-in member's notices in this business (`/me/notifications`): the monthly report, trial and payment
 * reminders, a page that is not listed yet, an inquiry waiting for a reply, referral credits (GROW-1, GROW-2).
 */
export function useNotices(organizationId: string) {
  const api = useApi();
  return useQuery({
    queryKey: noticesKey(organizationId),
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/organizations/{organizationId}/me/notifications", {
          params: { path: { organizationId }, query: { limit: 50 } },
        }),
      ),
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  });
}

export function useMarkNoticeRead(organizationId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (itemId: string) =>
      unwrap(
        api.POST("/api/v1/organizations/{organizationId}/me/notifications/{itemId}/read", {
          params: { path: { organizationId, itemId } },
        }),
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: noticesKey(organizationId) }),
  });
}

export function useMarkAllNoticesRead(organizationId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      unwrap(
        api.POST("/api/v1/organizations/{organizationId}/me/notifications/read-all", {
          params: { path: { organizationId } },
        }),
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: noticesKey(organizationId) }),
  });
}

/** Where a notice leads in the console, by its kind; a kind the console does not know has no button. */
const targets: Record<string, { to: string; label: string }> = {
  "report.monthly": { to: "report", label: "לדוח החודשי" },
  "nudge.trial_week": { to: "billing", label: "לעמוד המנוי" },
  "nudge.trial_soon": { to: "billing", label: "לעמוד המנוי" },
  "nudge.payment_failed": { to: "billing", label: "לעמוד המנוי" },
  "nudge.page_incomplete": { to: "business", label: "לדף העסק" },
  "nudge.inquiry_waiting": { to: "inquiries", label: "לפניות" },
  "inquiry.new": { to: "inquiries", label: "לפניות" },
  "inquiry.message": { to: "inquiries", label: "לפניות" },
  "referral.credited": { to: "referrals", label: "להזמנת בעלי מקצוע" },
  "referral.welcome": { to: "billing", label: "לעמוד המנוי" },
};

export function noticeTarget(kind: string) {
  return targets[kind] ?? null;
}

/** The day and time a notice came, on the business's clock in Israel. */
export function noticeTime(iso: string) {
  return new Intl.DateTimeFormat("he-IL", {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jerusalem",
  }).format(new Date(iso));
}
