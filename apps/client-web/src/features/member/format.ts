import type { IsoDate } from "../../shared/utilities/dates";

const weekdayLong = new Intl.DateTimeFormat("he-IL", { weekday: "long" });
const asDate = (iso: IsoDate) => new Date(`${iso}T00:00:00`);

/** "יום רביעי", "שבת": day names in full (brand book). */
export function dayName(iso: IsoDate): string {
  return weekdayLong.format(asDate(iso));
}
