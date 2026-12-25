// Times as the business sees them: the API sends UTC instants, and every time a member reads is in the business's own
// IANA time zone (docs/29 section 2), not the phone's.
import type { IsoDate } from "../../shared/utilities/dates";

/** The API's fallback when a studio has no zone (TimetableService.StudioZoneAsync). */
export const defaultTimeZone = "Asia/Jerusalem";

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(key: string, options: Intl.DateTimeFormatOptions, locale = "he-IL"): Intl.DateTimeFormat {
  let found = formatters.get(key);
  if (!found) {
    found = new Intl.DateTimeFormat(locale, options);
    formatters.set(key, found);
  }
  return found;
}

/** "17:30": the instant's time of day in the studio. */
export function clockTime(instant: string | Date, timeZone: string): string {
  const parts = formatter(`time|${timeZone}`, {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "00";
  return `${part("hour")}:${part("minute")}`;
}

/** The instant's calendar date in the studio, e.g. "2026-10-13". */
export function studioDate(instant: string | Date, timeZone: string): IsoDate {
  // en-CA writes dates as YYYY-MM-DD.
  return formatter(`date|${timeZone}`, { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }, "en-CA").format(
    new Date(instant),
  );
}

/** Today in the studio. */
export function studioToday(timeZone: string, now: Date = new Date()): IsoDate {
  return studioDate(now, timeZone);
}
