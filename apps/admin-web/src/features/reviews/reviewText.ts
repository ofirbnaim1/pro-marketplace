// Shared wording and formatting for reviews in the console (docs/55, task M-8).
import type { Schemas } from "@promarket/api-client";
import type { ChipTone } from "../../shared/design-system";
import { formatInstant } from "../../shared/utilities/dates";

export type ReviewScores = Schemas["ReviewScores"];
export type Rating = Schemas["Rating"];

export const scoreParameters = [
  { key: "quality", label: "איכות העבודה" },
  { key: "price", label: "מחיר" },
  { key: "time", label: "עמידה בזמנים" },
  { key: "attitude", label: "יחס ושירות" },
] as const;

export const reportReasons = [
  { value: "abuse", label: "תוכן פוגעני" },
  { value: "not_a_customer", label: "הכותב לא היה לקוח" },
  { value: "personal_data", label: "יש בה פרטים אישיים" },
  { value: "other", label: "סיבה אחרת" },
] as const;

export type ReportReason = (typeof reportReasons)[number]["value"];

export const reasonLabel = (reason: string) => reportReasons.find((r) => r.value === reason)?.label ?? reason;

export const reviewStatus: Record<string, { text: string; tone: ChipTone }> = {
  published: { text: "מפורסמת", tone: "success" },
  held: { text: "מוסתרת עד החלטה", tone: "warning" },
  hidden_by_operator: { text: "הוסתרה", tone: "danger" },
};

const one = new Intl.NumberFormat("he-IL", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export const scoreText = (score: number | null | undefined) =>
  score === null || score === undefined ? "—" : one.format(score);

/** "ביקורת אחת", "12 ביקורות". */
export const reviewCountText = (count: number) => (count === 1 ? "ביקורת אחת" : `${count} ביקורות`);

export const stars = (score: number) => "★".repeat(Math.round(score)) + "☆".repeat(5 - Math.round(score));

export const shortDay = (iso: string) => formatInstant(iso);

/** The scores as one line: "איכות העבודה 5 · מחיר 4 · …". */
export const scoresLine = (scores: ReviewScores) =>
  scoreParameters.map((p) => `${p.label} ${scores[p.key]}`).join(" · ");
