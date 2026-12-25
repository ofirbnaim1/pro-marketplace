// The monthly report (GROW-1): the month's numbers beside the month before, and a few plain words about what is
// weak. The API returns the numbers; the comparison and the advice are made here so the words stay with the screen.
import { useQuery } from "@tanstack/react-query";
import { ProMarketApiError, unwrap, type Schemas } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";
import { useStudio } from "../console/studio";
import type { KpiChange } from "../../shared/design-system";

export type BusinessReport = Schemas["BusinessReport"];
export type MonthStats = Schemas["BusinessMonthStats"];

/** The month `YYYY-MM` of a date, in the local calendar (the API's months are Israel's, and so is the user's). */
export const monthKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

/** How many months back the picker goes: a year is what a business looks at; the API allows three. */
export const MONTHS_BACK = 12;

/** This month and the 12 before it, newest first, for the picker. */
export function monthOptions(today: Date): string[] {
  return Array.from({ length: MONTHS_BACK + 1 }, (_, i) =>
    monthKey(new Date(today.getFullYear(), today.getMonth() - i, 1)),
  );
}

const monthFormat = new Intl.DateTimeFormat("he-IL", { month: "long", year: "numeric" });
const monthOnlyFormat = new Intl.DateTimeFormat("he-IL", { month: "long" });

/** "דצמבר 2026". */
export function monthLabel(key: string): string {
  const [year, month] = key.split("-").map(Number);
  return monthFormat.format(new Date(year!, month! - 1, 1));
}

/** "דצמבר", for a sentence that already names the year's context. */
export function monthName(key: string): string {
  const [year, month] = key.split("-").map(Number);
  return monthOnlyFormat.format(new Date(year!, month! - 1, 1));
}

export function useBusinessReport(month: string) {
  const api = useApi();
  const { organizationId } = useStudio();
  return useQuery({
    queryKey: ["studio", organizationId, "business-report", month] as const,
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/organizations/{organizationId}/business/report", {
          params: { path: { organizationId }, query: { month } },
        }),
      ),
    staleTime: 60_000,
    // A 4xx (a plan without the report, a wrong month) will not change on a retry; a network error or a 5xx might.
    retry: (failures, error) => failures < 1 && !(error instanceof ProMarketApiError && error.status < 500),
  });
}

/**
 * A count's change against the month before, in percent. Null when the month before had none: there is nothing to
 * compare with, and "up from zero" is not a percentage.
 */
export function percentChange(current: number, previous: number): KpiChange | null {
  if (previous <= 0) return null;
  return { delta: Math.round(((current - previous) / previous) * 100), unit: "%" };
}

/** A rating's change in points (one decimal); null when either month has no review. */
export function pointsChange(current: number | null, previous: number | null): KpiChange | null {
  if (current === null || previous === null) return null;
  return { delta: Math.round((current - previous) * 10) / 10, unit: "" };
}

/** A reply time's change in percent; null when either month has no answered inquiry. */
export function minutesChange(current: number | null, previous: number | null): KpiChange | null {
  if (current === null || previous === null) return null;
  return percentChange(current, previous);
}

/** "12 דק׳", "שעה", "2 שעות ו־30 דק׳"; a dash when nothing was answered. */
export function minutesText(minutes: number | null): string {
  if (minutes === null) return "—";
  if (minutes < 60) return `${minutes} דק׳`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const hoursText = hours === 1 ? "שעה" : `${hours} שעות`;
  return rest === 0 ? hoursText : `${hoursText} ו־${rest} דק׳`;
}

/** A one-decimal score: "4.8"; a dash when there is no review. */
export const scoreText = (score: number | null) => (score === null ? "—" : score.toFixed(1));

/** A reply slower than this is the first thing worth telling a business about: customers pick whoever answers first. */
export const SLOW_REPLY_MINUTES = 60;

/** Views at which the share of visitors who start to contact the business is worth a remark. */
export const FEW_CONTACTS_MIN_VIEWS = 30;
export const FEW_CONTACTS_SHARE = 0.05;

export interface Advice {
  id: "slow-reply" | "unanswered" | "no-reviews" | "few-contacts" | "no-views";
  text: string;
  /** Where the business can act on it, relative to `/o/:slug/`; null when there is nothing to open. */
  to: string | null;
  linkLabel: string | null;
}

/**
 * What to tell the business, most important first and never more than three lines. `isOver` is whether the month has
 * ended: in the month in progress, "no views" and "no reviews yet" are not a verdict.
 */
export function adviceFor(report: BusinessReport, isOver: boolean): Advice[] {
  const { current } = report;
  const lines: Advice[] = [];

  if (current.inquiries > 0 && current.firstReplyMinutes === null) {
    lines.push({
      id: "unanswered",
      text: "הגיעו פניות ואף אחת לא נענתה. לקוחות בוחרים את מי שעונה ראשון, אז כדאי לענות לכל פנייה, גם בשורה אחת.",
      to: "inquiries",
      linkLabel: "לפניות מלקוחות",
    });
  } else if (current.firstReplyMinutes !== null && current.firstReplyMinutes > SLOW_REPLY_MINUTES) {
    lines.push({
      id: "slow-reply",
      text: `זמן המענה הראשון שלכם היה ${minutesText(current.firstReplyMinutes)}. לקוחות בוחרים את מי שעונה ראשון, ושווה לנסות לענות בתוך שעה.`,
      to: "inquiries",
      linkLabel: "לפניות מלקוחות",
    });
  }

  if (current.newReviews === 0 && (isOver || current.inquiriesWon > 0)) {
    lines.push({
      id: "no-reviews",
      text: "לא נכנסו ביקורות חדשות. ביקורות מביאות לקוחות חדשים: שלחו בקשת ביקורת ללקוחות שסיימתם אצלם עבודה.",
      to: "reviews",
      linkLabel: "לבקשות ביקורת",
    });
  }

  if (current.pageViews >= FEW_CONTACTS_MIN_VIEWS && current.contactStarts / current.pageViews < FEW_CONTACTS_SHARE) {
    lines.push({
      id: "few-contacts",
      text: "הרבה נכנסים לדף העסק, ומעטים פונים. תמונות של עבודות ומחירון ברור עוזרים ללקוח להחליט.",
      to: "business",
      linkLabel: "לעריכת דף העסק",
    });
  }

  if (current.pageViews === 0 && isOver) {
    lines.push({
      id: "no-views",
      text: "אף אחד לא ביקר בדף העסק. שתפו את הקישור ללקוחות ובקבוצות, כדי שיגיעו אליו.",
      to: "business",
      linkLabel: "לדף העסק",
    });
  }

  return lines.slice(0, 3);
}
