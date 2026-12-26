// The customer's inquiries and their chat (docs/56 section 1, docs/51 sections 2.1 and 3.1, task M-5). The reads are the
// caller's own, keyed by the account; the chat refreshes itself while open, since there is no live channel yet.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ProMarketApiError, unwrap, type Schemas } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";
import { useAuth } from "../../auth/AuthProvider";
import { errorMessage } from "../../api/errors";
import { sendToStorage } from "../member/myProfile";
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

type PhotoType = Schemas["InquiryPhotoUploadRequest"]["contentType"];

/**
 * One photo for the customer's inquiry (task INQ-2): an upload ticket, the file straight to storage, then finalize,
 * where the API checks and re-encodes it. Returns its id, to send in `mediaIds`.
 */
export function useUploadInquiryPhoto() {
  const api = useApi();
  return async (inquiryId: string, file: File): Promise<string> => {
    const ticket = await unwrap(
      api.POST("/api/v1/me/inquiries/{inquiryId}/photos", {
        params: { path: { inquiryId } },
        body: { contentType: file.type as PhotoType, bytes: file.size },
      }),
    );
    await sendToStorage(ticket.uploadForm, file);
    const photo = await unwrap(
      api.POST("/api/v1/me/inquiries/{inquiryId}/photos/{mediaId}/finalize", {
        params: { path: { inquiryId, mediaId: ticket.mediaId } },
      }),
    );
    return photo.mediaId;
  };
}

/** A send: text, photos or both. Photos are uploaded one by one first, then sent together with the text. */
export function useSendMessage(id: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  const upload = useUploadInquiryPhoto();
  return useMutation({
    mutationFn: async ({ body, files = [] }: { body: string; files?: File[] }) => {
      const mediaIds: string[] = [];
      for (const file of files) mediaIds.push(await upload(id, file));
      const message = await unwrap(
        api.POST("/api/v1/me/inquiries/{inquiryId}/messages", {
          params: { path: { inquiryId: id } },
          body: mediaIds.length > 0 ? { body: body || null, mediaIds } : { body },
        }),
      );
      return { message, withPhotos: mediaIds.length > 0 };
    },
    onSuccess: ({ message, withPhotos }) => {
      if (withPhotos) {
        // One message per photo was written; the conversation is read again to show them all.
        void queryClient.invalidateQueries({ queryKey: inquiryKey(id), exact: true });
      } else {
        queryClient.setQueryData<Inquiry>(inquiryKey(id), (inquiry) =>
          inquiry ? { ...inquiry, messages: [...inquiry.messages, message] } : inquiry,
        );
      }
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
  "inquiry.daily_limit": "הגעתם היום למספר הפניות המרבי. אפשר לשלוח שוב מחר.",
  "inquiry.business_limit": "כבר נשלחה פנייה לעסק הזה השבוע. אפשר להמשיך בשיחה הקיימת:",
  "inquiry.own_business": "אי אפשר לשלוח פנייה לעסק שלכם.",
  "inquiry.name_required": "כתבו את השם שלכם, כדי שהעסק יידע למי לענות.",
  "inquiry.trade_not_offered": "העסק לא מציע את סוג העבודה הזה. בחרו מהרשימה.",
  "inquiry.city_not_served": "העסק לא עובד בעיר הזו. בחרו מהרשימה.",
  "inquiry.closed": "הפנייה סגורה, ואי אפשר לשלוח בה הודעות.",
  "inquiry.not_found": "הפנייה לא נמצאה.",
  "review_request.not_found": "הקישור לביקורת כבר לא בתוקף.",
  "business.not_found": "העסק לא נמצא, או שהעמוד שלו לא פעיל כרגע.",
  "message.body_too_long": "הודעה יכולה להכיל עד 2000 תווים.",
  "message.too_many_photos": "אפשר לצרף עד 5 תמונות בכל שליחה.",
  "message.photo_invalid": "אחת התמונות לא הועלתה כמו שצריך. בחרו אותה שוב.",
  "inquiry.too_many_photos": "הגעתם למספר התמונות המרבי בפנייה הזו.",
  "media.type": "אפשר לצרף תמונות JPEG, PNG או WebP בלבד.",
  "media.too_large": "תמונה יכולה להיות עד 8MB.",
  "media.empty": "הקובץ ריק. בחרו תמונה אחרת.",
  "media.not_an_image": "הקובץ הזה לא תמונה שאפשר להשתמש בה. בחרו תמונה אחרת.",
  "media.unavailable": "אי אפשר לשלוח תמונות כרגע. אפשר לשלוח הודעה בלי תמונה.",
  "media.storage_refused": "שליחת התמונה נכשלה. נסו שוב.",
};

/** Photos chosen on the contact form wait here while the customer signs in (files can't be kept in session storage). */
const pendingPhotos = new Map<string, File[]>();

export function keepPhotos(slug: string, files: File[]) {
  if (files.length > 0) pendingPhotos.set(slug, files);
  else pendingPhotos.delete(slug);
}

export function takePhotos(slug: string): File[] {
  const files = pendingPhotos.get(slug) ?? [];
  pendingPhotos.delete(slug);
  return files;
}

/** A sentence for an inquiry error: its own codes first, then the app's shared messages. */
export function inquiryError(error: unknown, fallback = "השליחה נכשלה. נסו שוב."): string {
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
