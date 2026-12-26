import { describe, expect, it } from "vitest";
import { dayText, jerusalemNow, openStatus, type HoursDay } from "./openingHours";
import { phoneText, telHref, whatsAppHref } from "./contact";

const day = (weekday: number, ...ranges: Array<[string, string]>): HoursDay => ({
  weekday,
  ranges: ranges.map(([opens, closes]) => ({ opens, closes })),
});

/** Sunday to Thursday 08:00 to 12:00 and 16:00 to 19:00, Friday 08:00 to 13:00, Saturday closed. */
const week: HoursDay[] = [
  ...[0, 1, 2, 3, 4].map((weekday) => day(weekday, ["08:00", "12:00"], ["16:00", "19:00"])),
  day(5, ["08:00", "13:00"]),
  day(6),
];

describe("opening hours (task HOURS-1)", () => {
  it("reads the weekday and minute in Jerusalem, summer and winter, whatever the device's zone", () => {
    expect(jerusalemNow(new Date("2026-07-02T09:30:00Z"))).toEqual({ weekday: 4, minute: 750 }); // Thursday 12:30, UTC+3
    expect(jerusalemNow(new Date("2026-12-24T09:30:00Z"))).toEqual({ weekday: 4, minute: 690 }); // Thursday 11:30, UTC+2
    expect(jerusalemNow(new Date("2026-12-25T22:30:00Z"))).toEqual({ weekday: 6, minute: 30 }); // Saturday 00:30
  });

  it("is open inside a range, until its end, and closed at the end minute", () => {
    expect(openStatus(week, new Date("2026-12-23T08:00:00Z"))).toEqual({ open: true, label: "פתוח עכשיו · עד 12:00" });
    expect(openStatus(week, new Date("2026-12-23T10:00:00Z"))?.open).toBe(false); // 12:00 sharp
    expect(openStatus(week, new Date("2026-12-23T06:00:00Z"))?.open).toBe(true); // 08:00 sharp
  });

  it("says when it opens next: later today, tomorrow, or on a named day", () => {
    // Wednesday 14:00 local: opens again today at 16:00.
    expect(openStatus(week, new Date("2026-12-23T12:00:00Z"))).toEqual({
      open: false,
      label: "סגור כרגע · נפתח היום ב־16:00",
    });
    // Wednesday 20:00 local: tomorrow at 08:00.
    expect(openStatus(week, new Date("2026-12-23T18:00:00Z"))).toEqual({
      open: false,
      label: "סגור כרגע · נפתח מחר ב־08:00",
    });
    // Friday 14:00 local: closed on Saturday, so Sunday, named.
    expect(openStatus(week, new Date("2026-12-25T12:00:00Z"))).toEqual({
      open: false,
      label: "סגור כרגע · נפתח ביום ראשון ב־08:00",
    });
  });

  it("shows nothing for a business without hours", () => {
    expect(openStatus(null, new Date())).toBeNull();
    expect(openStatus([day(0), day(1)], new Date())).toBeNull();
  });

  it("writes a day's ranges, a closed day and midnight", () => {
    expect(dayText(week[0])).toBe("08:00–12:00 · 16:00–19:00");
    expect(dayText(week[6])).toBe("סגור");
    expect(dayText(undefined)).toBe("סגור");
    expect(dayText(day(1, ["00:00", "24:00"]))).toBe("00:00–00:00");
  });

  it("writes the phone as Israelis read it and builds the call and WhatsApp links", () => {
    expect(phoneText("+972502345678")).toBe("050-2345678");
    expect(phoneText("+97235551234")).toBe("03-5551234");
    expect(telHref("+972502345678")).toBe("tel:+972502345678");
    const whatsApp = new URL(whatsAppHref("+972502345678", "מיזוג אלון"));
    expect(whatsApp.origin + whatsApp.pathname).toBe("https://wa.me/972502345678");
    expect(whatsApp.searchParams.get("text")).toBe("שלום מיזוג אלון, הגעתי אליכם דרך ProMarket");
  });
});
