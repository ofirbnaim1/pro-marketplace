// Complaints about a job on the business's and the operator's side (task TRUST-1, docs/55 section 9).
import { useQuery } from "@tanstack/react-query";
import { ProMarketApiError, unwrap, type Schemas } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";
import { errorMessage } from "../../api/errors";

export type Complaint = Schemas["Complaint"];
export type ComplaintCategory = Schemas["ComplaintCategory"];
export type ComplaintOutcome = NonNullable<Complaint["outcome"]>;

export const complaintsPermission = "inquiries.manage";

export const categoryLabels: Record<ComplaintCategory, string> = {
  no_show: "לא הגיע",
  price_changed: "מחיר שונה מהמוסכם",
  work_quality: "איכות העבודה",
  behaviour: "התנהגות",
  other: "אחר",
};

export const outcomeLabels: Record<ComplaintOutcome, string> = {
  resolved: "נפתר",
  unfounded: "לא מוצדק",
  referred: "הועבר לטיפול",
  warning: "אזהרה לעסק",
  suspension: "השעיית עסק",
};

export const outcomes = Object.keys(outcomeLabels) as ComplaintOutcome[];

const day = new Intl.DateTimeFormat("he-IL", { day: "numeric", month: "numeric", timeZone: "Asia/Jerusalem" });
/** "12.3": a due date or a closing date, Israel time. */
export const dayText = (iso: string) => day.format(new Date(iso)).replace("/", ".");
export const isLate = (iso: string) => new Date(iso).getTime() < Date.now();

export function useBusinessComplaints(organizationId: string, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: ["business-complaints", organizationId],
    queryFn: () =>
      unwrap(api.GET("/api/v1/organizations/{organizationId}/complaints", { params: { path: { organizationId } } })),
    enabled,
    refetchInterval: 60_000,
    staleTime: 10_000,
  });
}

const messages: Record<string, string> = {
  "complaint.answer_required": "כתבו את התגובה.",
  "complaint.answer_too_long": "התגובה יכולה להכיל עד 1500 תווים.",
  "complaint.already_answered": "כבר הגבתם לדיווח הזה. אפשר להגיב פעם אחת בלבד.",
  "complaint.closed": "הדיווח כבר נסגר.",
  "complaint.not_found": "הדיווח לא נמצא.",
  "complaint.outcome_invalid": "בחרו תוצאה.",
  "complaint.note_length": "ההסבר ללקוח צריך להיות באורך של 5 עד 500 תווים.",
  "complaint.forbidden": "רק בעלים של העסק יכולים להגיב לדיווח.",
};

export function complaintError(error: unknown, fallback: string): string {
  if (error instanceof ProMarketApiError && messages[error.code]) return messages[error.code]!;
  return errorMessage(error, fallback);
}
