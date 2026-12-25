// The business's inquiries and their chat in the console (docs/51 section 3.2, docs/56 section 1, task M-5). Every
// read is the tenant's own (`inquiries.manage`); the inbox refreshes itself, since there is no live channel yet.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ProMarketApiError, unwrap, type Schemas } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";
import { errorMessage } from "../../api/errors";

export type Inquiry = Schemas["Inquiry"];
export type InquirySummary = Schemas["InquirySummary"];
export type InquiryList = Schemas["InquiryList"];
export type InquiryStatus = Schemas["InquiryStatus"];
export type InquiryUrgency = Schemas["InquiryUrgency"];
export type SettableStatus = Schemas["InquiryStatusRequest"]["status"];

export const inquiriesPermission = "inquiries.manage";

const listKey = (organizationId: string) => ["business-inquiries", organizationId] as const;
const inquiryKey = (organizationId: string, id: string) => ["business-inquiries", organizationId, id] as const;

export const statusLabels: Record<InquiryStatus, string> = {
  new: "חדשה",
  contacted: "בשיחה",
  quoted: "נשלחה הצעת מחיר",
  won: "העבודה בוצעה",
  lost: "לא נסגר",
  closed: "סגורה",
};

export const statusTones: Record<InquiryStatus, "brand" | "info" | "success" | "neutral" | "warning"> = {
  new: "warning",
  contacted: "info",
  quoted: "brand",
  won: "success",
  lost: "neutral",
  closed: "neutral",
};

/** What the professional may set by hand; `new` is only ever the start. */
export const settableStatuses: SettableStatus[] = ["contacted", "quoted", "won", "lost", "closed"];

export const urgencyLabels: Record<InquiryUrgency, string> = {
  today: "דחוף, היום",
  this_week: "השבוע",
  flexible: "גמיש",
};

/**
 * The one measure of "waiting for your reply": conversations whose customer wrote something not read yet. The nav
 * badge, the inbox headline and the dashboard all show this number.
 */
export const waitingText = (count: number) => (count === 1 ? "פנייה אחת מחכה לתשובה" : `${count} פניות מחכות לתשובה`);

/** The inbox, latest conversation first; `enabled` is false for a member without `inquiries.manage`. */
export function useBusinessInquiries(organizationId: string, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: listKey(organizationId),
    queryFn: () =>
      unwrap(api.GET("/api/v1/organizations/{organizationId}/inquiries", { params: { path: { organizationId } } })),
    enabled,
    refetchInterval: 60_000,
    staleTime: 10_000,
  });
}

export function useBusinessInquiry(organizationId: string, id: string) {
  const api = useApi();
  return useQuery({
    queryKey: inquiryKey(organizationId, id),
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/organizations/{organizationId}/inquiries/{inquiryId}", {
          params: { path: { organizationId, inquiryId: id } },
        }),
      ),
    refetchInterval: 10_000,
    retry: (failures, error) => failures < 1 && !(error instanceof ProMarketApiError && error.status < 500),
  });
}

export function useAnswer(organizationId: string, id: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: string) =>
      unwrap(
        api.POST("/api/v1/organizations/{organizationId}/inquiries/{inquiryId}/messages", {
          params: { path: { organizationId, inquiryId: id } },
          body: { body },
        }),
      ),
    onSuccess: (message) => {
      queryClient.setQueryData<Inquiry>(inquiryKey(organizationId, id), (inquiry) =>
        // The first answer moves a new inquiry to "contacted" on the server (docs/56 section 1.1); show it at once.
        inquiry
          ? {
              ...inquiry,
              status: inquiry.status === "new" ? "contacted" : inquiry.status,
              messages: [...inquiry.messages, message],
            }
          : inquiry,
      );
      void queryClient.invalidateQueries({ queryKey: listKey(organizationId), exact: true });
    },
  });
}

export function useMarkRead(organizationId: string, id: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      unwrap(
        api.POST("/api/v1/organizations/{organizationId}/inquiries/{inquiryId}/read", {
          params: { path: { organizationId, inquiryId: id } },
        }),
      ),
    onSuccess: () => {
      queryClient.setQueryData<InquiryList>(listKey(organizationId), (list) =>
        list
          ? {
              ...list,
              items: list.items.map((item) => (item.id === id ? { ...item, unread: 0 } : item)),
              unreadConversations: list.items.filter((item) => item.id !== id && item.unread > 0).length,
            }
          : list,
      );
    },
  });
}

export function useSetStatus(organizationId: string, id: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (status: SettableStatus) =>
      unwrap(
        api.PUT("/api/v1/organizations/{organizationId}/inquiries/{inquiryId}/status", {
          params: { path: { organizationId, inquiryId: id } },
          body: { status },
        }),
      ),
    onSuccess: (inquiry) => {
      queryClient.setQueryData(inquiryKey(organizationId, id), inquiry);
      void queryClient.invalidateQueries({ queryKey: listKey(organizationId), exact: true });
    },
  });
}

const messages: Record<string, string> = {
  "inquiry.closed": "הפנייה סגורה. כדי לכתוב בה, שנו קודם את הסטטוס.",
  "inquiry.not_found": "הפנייה לא נמצאה.",
  "message.body_too_long": "הודעה יכולה להכיל עד 2000 תווים.",
};

export function inquiryError(error: unknown, fallback = "לא הצלחנו לשמור. נסו שוב."): string {
  if (error instanceof ProMarketApiError && messages[error.code]) return messages[error.code]!;
  return errorMessage(error, fallback);
}

const time = new Intl.DateTimeFormat("he-IL", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jerusalem" });
const day = new Intl.DateTimeFormat("he-IL", { day: "numeric", month: "numeric", timeZone: "Asia/Jerusalem" });
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" });

/** "14:05" today, "12.3" on another day, in Israel time (P-4). */
export function whenText(iso: string, now = new Date()): string {
  const at = new Date(iso);
  return dayKey.format(at) === dayKey.format(now) ? time.format(at) : day.format(at).replace("/", ".");
}

export function clockText(iso: string): string {
  return time.format(new Date(iso));
}
