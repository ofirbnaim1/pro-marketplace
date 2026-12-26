// A business's weekly opening hours and the "open now" badge (task HOURS-1, docs/52 section 6). The week is Sunday (0)
// to Saturday (6) and the times are local wall-clock time in Asia/Jerusalem, whatever the visitor's own time zone is.
import type { Schemas } from "@promarket/api-client";

export type HoursDay = Schemas["HoursDay"];

export const WEEKDAY_NAMES = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"] as const;

const WEEKDAY_BY_SHORT: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** The weekday (0 = Sunday) and the minute of the day in Asia/Jerusalem at `date`. */
export function jerusalemNow(date: Date): { weekday: number; minute: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jerusalem",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return {
    weekday: WEEKDAY_BY_SHORT[value("weekday")] ?? 0,
    minute: Number(value("hour")) * 60 + Number(value("minute")),
  };
}

/** "08:30" as minutes from midnight ("24:00" is 1440). */
export function minuteOf(time: string): number {
  const [hours = "0", minutes = "0"] = time.split(":");
  return Number(hours) * 60 + Number(minutes);
}

/** "17:00"; "24:00" is read as midnight, "00:00". */
export function timeText(time: string): string {
  return time === "24:00" ? "00:00" : time;
}

/** "08:00–12:30 · 16:00–19:00", or "סגור" for a day without ranges. */
export function dayText(day: HoursDay | undefined): string {
  if (!day || day.ranges.length === 0) return "סגור";
  return day.ranges.map((range) => `${timeText(range.opens)}–${timeText(range.closes)}`).join(" · ");
}

export interface OpenStatus {
  open: boolean;
  /** "פתוח עכשיו · עד 17:00" or "סגור כרגע · נפתח מחר ב־08:00". */
  label: string;
}

/** Open now by the hours at `date` (a range's end is not open); null when the business entered no hours. */
export function openStatus(hours: readonly HoursDay[] | null, date: Date): OpenStatus | null {
  if (!hours || !hours.some((day) => day.ranges.length > 0)) return null;
  const { weekday, minute } = jerusalemNow(date);
  const today = hours.find((day) => day.weekday === weekday);
  const current = today?.ranges.find((range) => minuteOf(range.opens) <= minute && minute < minuteOf(range.closes));
  if (current) return { open: true, label: `פתוח עכשיו · עד ${timeText(current.closes)}` };

  // The next range that opens: later today, or on one of the next seven days.
  for (let ahead = 0; ahead <= 7; ahead += 1) {
    const day = hours.find((candidate) => candidate.weekday === (weekday + ahead) % 7);
    const next = day?.ranges.find((range) => ahead > 0 || minuteOf(range.opens) > minute);
    if (!next) continue;
    const when = ahead === 0 ? "היום" : ahead === 1 ? "מחר" : `ביום ${WEEKDAY_NAMES[(weekday + ahead) % 7]}`;
    return { open: false, label: `סגור כרגע · נפתח ${when} ב־${next.opens}` };
  }
  return { open: false, label: "סגור כרגע" };
}
