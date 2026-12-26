// Complaints about a job, from the customer's side (task TRUST-1, docs/55 section 9): the words, the hooks and the
// error sentences. A customer reports a problem with a business they contacted through the platform; the business
// answers once and ProMarket's team closes the report with an outcome and a note.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ProMarketApiError, unwrap, type Schemas } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";
import { useAuth } from "../../auth/AuthProvider";
import { errorMessage } from "../../api/errors";
import { useUploadInquiryPhoto } from "../inquiries/inquiries";

export type Complaint = Schemas["Complaint"];
export type ComplaintCategory = Schemas["ComplaintCategory"];

/** The working response times (an owner decision, docs/55 section 9.4); the API states the real dates per complaint. */
export const businessAnswerDays = 3;
export const platformDecisionDays = 7;
export const maxComplaintPhotos = 5;

export const categoryLabels: Record<ComplaintCategory, string> = {
  no_show: "לא הגיע",
  price_changed: "מחיר שונה מהמוסכם",
  work_quality: "איכות העבודה",
  behaviour: "התנהגות",
  other: "אחר",
};

export const categories = Object.keys(categoryLabels) as ComplaintCategory[];

/** What the customer reads about the outcome ProMarket's team chose. */
export const outcomeLabels: Record<NonNullable<Complaint["outcome"]>, string> = {
  resolved: "הנושא נפתר",
  unfounded: "הדיווח נמצא לא מבוסס",
  referred: "הנושא הועבר לטיפול",
  warning: "העסק קיבל אזהרה",
  suspension: "העסק הושעה",
};

const myComplaintsKey = (inquiryId: string) => ["my-complaints", inquiryId] as const;

export function useMyComplaints(inquiryId: string) {
  const api = useApi();
  const { isSignedIn } = useAuth();
  return useQuery({
    queryKey: myComplaintsKey(inquiryId),
    queryFn: () => unwrap(api.GET("/api/v1/me/complaints", { params: { query: { inquiryId } } })),
    enabled: isSignedIn && inquiryId !== "",
    staleTime: 15_000,
  });
}

/** Photos are uploaded one by one to the inquiry first (the chat's pipeline), then the report is sent with their ids. */
export function useCreateComplaint(inquiryId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  const upload = useUploadInquiryPhoto();
  return useMutation({
    mutationFn: async ({
      category,
      description,
      files,
    }: {
      category: ComplaintCategory;
      description: string;
      files: File[];
    }) => {
      const mediaIds: string[] = [];
      for (const file of files) mediaIds.push(await upload(inquiryId, file));
      return unwrap(
        api.POST("/api/v1/me/inquiries/{inquiryId}/complaints", {
          params: { path: { inquiryId } },
          body: { category, description: description.trim(), mediaIds },
        }),
      );
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: myComplaintsKey(inquiryId) });
    },
  });
}

const messages: Record<string, string> = {
  "complaint.category_invalid": "בחרו מה הייתה הבעיה.",
  "complaint.description_too_short": "תארו את הבעיה בכמה מילים (לפחות 10 תווים).",
  "complaint.description_too_long": "התיאור יכול להכיל עד 1500 תווים.",
  "complaint.too_many_photos": "אפשר לצרף עד 5 תמונות.",
  "complaint.photo_invalid": "אחת התמונות לא הועלתה. בחרו אותה שוב.",
  "complaint.already_open": "כבר יש דיווח פתוח על הפנייה הזו. אפשר לעקוב אחריו כאן.",
  "complaint.too_many_open": "עדיין יש לכם דיווחים פתוחים. אפשר לשלוח דיווח נוסף אחרי שנסיים לטפל בהם.",
  "complaint.rate_limited": "הגעתם היום למספר הדיווחים המרבי. אפשר לשלוח שוב מחר.",
  "inquiry.not_found": "הפנייה לא נמצאה.",
  "inquiry.closed": "אי אפשר להעלות תמונות לפנייה סגורה. אפשר לשלוח את הדיווח בלי תמונות.",
  "inquiry.too_many_photos": "הגעתם למספר התמונות המרבי בפנייה הזו.",
  "media.type": "אפשר לצרף תמונות JPEG, PNG או WebP בלבד.",
  "media.too_large": "גודל התמונה המרבי הוא 8MB.",
  "media.empty": "הקובץ ריק. בחרו תמונה אחרת.",
  "media.not_an_image": "הקובץ שנבחר אינו תמונה תקינה. בחרו תמונה אחרת.",
  "media.unavailable": "אי אפשר לצרף תמונות כרגע. אפשר לשלוח את הדיווח בלי תמונות.",
  "media.storage_refused": "לא הצלחנו להעלות את התמונה. נסו שוב.",
};

export function complaintError(error: unknown, fallback = "לא הצלחנו לשלוח את הדיווח. נסו שוב."): string {
  if (error instanceof ProMarketApiError && messages[error.code]) return messages[error.code]!;
  return errorMessage(error, fallback);
}

const day = new Intl.DateTimeFormat("he-IL", { day: "numeric", month: "numeric", timeZone: "Asia/Jerusalem" });

/** "12.3": a due date or a closing date, Israel time. */
export const dayText = (iso: string) => day.format(new Date(iso)).replace("/", ".");
