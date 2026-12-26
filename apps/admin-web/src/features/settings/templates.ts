import { ProMarketApiError, type Schemas } from "@promarket/api-client";

export type NotificationGroup = Schemas["NotificationGroup"];
export type TemplateChannelName = "inbox" | "push";
export type TemplateField = `${TemplateChannelName}.${"subject" | "body"}`;

export const groupLabels: Record<NotificationGroup, string> = {
  bookings: "פניות וביקורות",
  studio: "הודעות מהעסק",
};

/** What each templated kind is about (docs/30 step 7); an unknown kind shows its code. */
const kindLabels: Record<string, string> = {
  "inquiry.new": "פנייה חדשה מלקוח",
  "inquiry.message": "הודעה חדשה מלקוח בפנייה",
  "inquiry.reply": "תשובת העסק ללקוח",
  "review.request": "בקשה לדרג את העבודה",
  "business.paused": "העסק הושהה בחיפוש (פניות שלא נענו)",
  "complaint.new": "דיווח חדש על בעיה מלקוח",
  "complaint.answered": "העסק הגיב לדיווח (ללקוח)",
  "complaint.closed": "הדיווח של הלקוח טופל (ללקוח)",
  "complaint.decided": "דיווח על העסק נסגר",
  "business.licence_decided": "הרישיון נבדק",
  "business.licence_expiring": "הרישיון עומד לפוג",
  "business.licence_expired": "הרישיון פג",
};

export const kindLabel = (kind: string) => kindLabels[kind] ?? kind;

/** The closed variable list of docs/30 section 6, in words; the API's list for the kind decides which apply. */
const variableLabels: Record<string, string> = {
  "person.firstName": "השם הפרטי",
  "studio.name": "שם העסק",
  "link.preferences": "קישור להעדפות ההתראות",
};

export const variableLabel = (name: string) => variableLabels[name] ?? name;

const variablePattern = /\{\{\s*([^{}]*?)\s*\}\}/g;

/** Variables in the text that the kind does not offer, as written (without braces). */
export function unknownVariables(text: string, allowed: readonly string[]): string[] {
  const found = Array.from(text.matchAll(variablePattern), (match) => match[1] ?? "");
  return [...new Set(found.filter((name) => !allowed.includes(name)))];
}

const fields: readonly TemplateField[] = ["inbox.subject", "inbox.body", "push.subject", "push.body"];

/**
 * The field and variable of a 400 `template.unknown_variable` (T1 on board #208): `errors[].field` per the Problem
 * schema, else a top-level `field`.
 */
export function unknownVariableError(error: unknown): { field: TemplateField; variable: string | null } | null {
  if (!(error instanceof ProMarketApiError) || error.code !== "template.unknown_variable") return null;
  const problem = (error.problem ?? {}) as {
    field?: unknown;
    variable?: unknown;
    errors?: { field?: unknown; code?: unknown }[];
  };
  const field = problem.errors?.find((entry) => fields.includes(entry.field as TemplateField))?.field ?? problem.field;
  if (!fields.includes(field as TemplateField)) return null;
  return { field: field as TemplateField, variable: typeof problem.variable === "string" ? problem.variable : null };
}
