// The customer's inquiries and their chat (docs/56 section 1, docs/51 sections 2.1 and 3.1, task M-5). The reads are the
// caller's own, keyed by the account; the chat refreshes itself while open, since there is no live channel yet.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ProMarketApiError, unwrap, type Schemas } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";
import { useAuth } from "../../auth/AuthProvider";
import { errorMessage } from "../../api/errors";
import { turnstileParams } from "../../api/turnstile";

export type Inquiry = Schemas["Inquiry"];
export type InquirySummary = Schemas["InquirySummary"];
export type InquiryList = Schemas["InquiryList"];
export type InquiryMessage = Schemas["InquiryMessage"];
export type InquiryStatus = Schemas["InquiryStatus"];
export type InquiryUrgency = Schemas["InquiryUrgency"];
export type CreateInquiryRequest = Schemas["CreateInquiryRequest"];

export const myInquiriesKey = ["my-inquiries"] as const;
const inquiryKey = (id: string) => ["my-inquiries", id] as const;

export const statusLabels: Record<InquiryStatus, string> = {
  new: "נשלחה",
  contacted: "בשיחה",
  quoted: "התקבלה הצעת מחיר",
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

export const urgencyLabels: Record<InquiryUrgency, string> = {
  today: "דחוף, היום",
  this_week: "השבוע",
  flexible: "גמיש",
};

const refreshList = 60_000;
const refreshChat = 10_000;

/** "My inquiries": every conversation, latest first; the tab's badge reads `unreadConversations`. */
export function useMyInquiries(enabled = true) {
  const api = useApi();
  const { isSignedIn } = useAuth();
  return useQuery({
    queryKey: myInquiriesKey,
    queryFn: () => unwrap(api.GET("/api/v1/me/inquiries")),
    enabled: enabled && isSignedIn,
    refetchInterval: refreshList,
    staleTime: 10_000,
  });
}

export function useMyInquiry(id: string) {
  const api = useApi();
  return useQuery({
    queryKey: inquiryKey(id),
    queryFn: () => unwrap(api.GET("/api/v1/me/inquiries/{inquiryId}", { params: { path: { inquiryId: id } } })),
    refetchInterval: refreshChat,
    retry: (failures, error) => failures < 1 && !(error instanceof ProMarketApiError && error.status < 500),
  });
}

export function useCreateInquiry() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateInquiryRequest) =>
      unwrap(api.POST("/api/v1/me/inquiries", { params: await turnstileParams(), body })),
    onSuccess: (inquiry) => {
      queryClient.setQueryData(inquiryKey(inquiry.id), inquiry);
      void queryClient.invalidateQueries({ queryKey: myInquiriesKey, exact: true });
    },
  });
}

export function useSendMessage(id: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: string) =>
      unwrap(
        api.POST("/api/v1/me/inquiries/{inquiryId}/messages", { params: { path: { inquiryId: id } }, body: { body } }),
      ),
    onSuccess: (message) => {
      queryClient.setQueryData<Inquiry>(inquiryKey(id), (inquiry) =>
        inquiry ? { ...inquiry, messages: [...inquiry.messages, message] } : inquiry,
      );
      void queryClient.invalidateQueries({ queryKey: myInquiriesKey, exact: true });
    },
  });
}

/** Marks the conversation read up to now; the list's badge follows. */
export function useMarkInquiryRead(id: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      unwrap(api.POST("/api/v1/me/inquiries/{inquiryId}/read", { params: { path: { inquiryId: id } } })),
    onSuccess: () => {
      queryClient.setQueryData<InquiryList>(myInquiriesKey, (list) =>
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

export function useCloseInquiry(id: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      unwrap(api.POST("/api/v1/me/inquiries/{inquiryId}/close", { params: { path: { inquiryId: id } } })),
    onSuccess: (inquiry) => {
      queryClient.setQueryData(inquiryKey(id), inquiry);
      void queryClient.invalidateQueries({ queryKey: myInquiriesKey, exact: true });
    },
  });
}

/**
 * The inquiry's review link (docs/55 section 3.1): a fresh single-use token each call, for this account only. The
 * caller opens `/r#<token>`, where the review is written.
 */
export function useOpenReviewLink(id: string) {
  const api = useApi();
  return useMutation({
    mutationFn: () =>
      unwrap(api.POST("/api/v1/me/inquiries/{inquiryId}/review-link", { params: { path: { inquiryId: id } } })),
  });
}

const inquiryMessages: Record<string, string> = {
  "inquiry.daily_limit": "שלחת היום את מספר הפניות המרבי. אפשר לשלוח שוב מחר.",
  "inquiry.business_limit": "כבר פנית לעסק הזה השבוע. אפשר להמשיך בשיחה הקיימת ב„הפניות שלי”.",
  "inquiry.own_business": "אי אפשר לשלוח פנייה לעסק שלך.",
  "inquiry.name_required": "כתבו את השם שלכם, כדי שבעל המקצוע יידע למי הוא עונה.",
  "inquiry.trade_not_offered": "העסק לא מציע את סוג העבודה הזה. בחרו מהרשימה.",
  "inquiry.city_not_served": "העסק לא עובד בעיר הזו. בחרו מהרשימה.",
  "inquiry.closed": "הפנייה סגורה, ואי אפשר לשלוח בה הודעות.",
  "inquiry.not_found": "הפנייה לא נמצאה.",
  "review_request.not_found": "הקישור לביקורת כבר לא בתוקף.",
  "business.not_found": "העסק לא נמצא, או שהעמוד שלו לא פעיל כרגע.",
  "message.body_too_long": "הודעה יכולה להכיל עד 2000 תווים.",
};

/** A sentence for an inquiry error: its own codes first, then the app's shared messages. */
export function inquiryError(error: unknown, fallback = "לא הצלחנו לשלוח. נסו שוב."): string {
  if (error instanceof ProMarketApiError && inquiryMessages[error.code]) return inquiryMessages[error.code]!;
  return errorMessage(error, fallback);
}

const draftKey = (slug: string) => `promarket.inquiry-draft.${slug}`;

/** What the customer typed before signing in waits in this tab until they come back (docs/51 journey 2.1 step 5). */
export function saveDraft(slug: string, draft: Partial<CreateInquiryRequest>) {
  try {
    sessionStorage.setItem(draftKey(slug), JSON.stringify(draft));
  } catch {
    // Storage can be off (private mode); the form simply starts empty after sign-in.
  }
}

export function takeDraft(slug: string): Partial<CreateInquiryRequest> | null {
  try {
    const text = sessionStorage.getItem(draftKey(slug));
    return text ? (JSON.parse(text) as Partial<CreateInquiryRequest>) : null;
  } catch {
    return null;
  }
}

export function clearDraft(slug: string) {
  try {
    sessionStorage.removeItem(draftKey(slug));
  } catch {
    // Nothing to clear.
  }
}

const time = new Intl.DateTimeFormat("he-IL", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jerusalem" });
const day = new Intl.DateTimeFormat("he-IL", { day: "numeric", month: "numeric", timeZone: "Asia/Jerusalem" });
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" });

/** "14:05" today, "12.3" on another day: Israel time, where every business and customer is (P-4). */
export function whenText(iso: string, now = new Date()): string {
  const at = new Date(iso);
  return dayKey.format(at) === dayKey.format(now) ? time.format(at) : day.format(at).replace("/", ".");
}

/** "14:05" for a message in the chat. */
export function clockText(iso: string): string {
  return time.format(new Date(iso));
}
