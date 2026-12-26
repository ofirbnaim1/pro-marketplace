// The business's inquiries and their chat in the console (docs/51 section 3.2, docs/56 section 1, task M-5). Every
// read is the tenant's own (`inquiries.manage`); the inbox refreshes itself, since there is no live channel yet.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ProMarketApiError, unwrap, type Schemas } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";
import { errorMessage } from "../../api/errors";
import { sendToStorage } from "../console/media";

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
  lost: "לא נסגרה עסקה",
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

type PhotoType = Schemas["InquiryPhotoUploadRequest"]["contentType"];

/**
 * An answer: text, photos or both (task INQ-2). Each photo is uploaded first (a ticket, the file straight to storage,
 * finalize, where the API checks and re-encodes it), then all are sent with the text.
 */
export function useAnswer(organizationId: string, id: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ body, files = [] }: { body: string; files?: File[] }) => {
      const mediaIds: string[] = [];
      for (const file of files) {
        const ticket = await unwrap(
          api.POST("/api/v1/organizations/{organizationId}/inquiries/{inquiryId}/photos", {
            params: { path: { organizationId, inquiryId: id } },
            body: { contentType: file.type as PhotoType, bytes: file.size },
          }),
        );
        await sendToStorage(ticket.uploadForm, file);
        const photo = await unwrap(
          api.POST("/api/v1/organizations/{organizationId}/inquiries/{inquiryId}/photos/{mediaId}/finalize", {
            params: { path: { organizationId, inquiryId: id, mediaId: ticket.mediaId } },
          }),
        );
        mediaIds.push(photo.mediaId);
      }
      const message = await unwrap(
        api.POST("/api/v1/organizations/{organizationId}/inquiries/{inquiryId}/messages", {
          params: { path: { organizationId, inquiryId: id } },
          body: mediaIds.length > 0 ? { body: body || null, mediaIds } : { body },
        }),
      );
      return { message, withPhotos: mediaIds.length > 0 };
    },
    onSuccess: ({ message, withPhotos }) => {
      if (withPhotos) {
        // One message per photo was written; the conversation is read again to show them all.
        void queryClient.invalidateQueries({ queryKey: inquiryKey(organizationId, id), exact: true });
      } else {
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
      }
      void queryClient.invalidateQueries({ queryKey: listKey(organizationId), exact: true });
      // Answering lifts rule R-7's pause, which the business page and the Today screen show.
      void queryClient.invalidateQueries({ queryKey: ["studio", organizationId, "business-page"], exact: true });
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
  "inquiry.closed": "הפנייה סגורה. כדי לכתוב בה, שנו קודם את מצב הפנייה.",
  "inquiry.not_found": "הפנייה לא נמצאה.",
  "message.body_too_long": "ההודעה ארוכה מדי. אפשר לכתוב עד 2000 תווים.",
  "message.too_many_photos": "אפשר לצרף עד 5 תמונות בכל שליחה.",
  "message.photo_invalid": "אחת התמונות לא הועלתה. בחרו אותה שוב.",
  "inquiry.too_many_photos": "הגעתם למספר התמונות המרבי בפנייה הזו.",
  "media.type": "אפשר לצרף תמונות JPEG, PNG או WebP בלבד.",
  "media.too_large": "התמונה גדולה מדי. הגודל המרבי הוא 8MB.",
  "media.empty": "הקובץ ריק. בחרו תמונה אחרת.",
  "media.not_an_image": "הקובץ אינו תמונה תקינה. בחרו תמונה אחרת.",
  "media.unavailable": "אי אפשר לשלוח תמונות כרגע. אפשר לשלוח הודעה בלי תמונה.",
  "media.storage_refused": "לא הצלחנו לשלוח את התמונה. נסו שוב.",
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
