import { describe, expect, it } from "vitest";
import { readProblem } from "./intake";

describe("readProblem (the free, on-device reading of 'what happened?')", () => {
  it.each([
    ["המזגן בסלון מטפטף מים", "mizug-avir"],
    ["המיזוג לא מקרר בכלל", "mizug-avir"],
    ["יש קצר והפקק קופץ", "chashmal"],
    ["השקע במטבח לא עובד", "chashmal"],
    ["נזילה מתחת לכיור במטבח", "instalator"],
    ["האסלה סתומה", "instalator"],
    ["הדוד לא מחמם מים חמים", "instalator"],
    ["צריך אינסטלטור", "instalator"],
    ["מחפש שרברב", "instalator"],
    ["צריך חשמלאי", "chashmal"],
    ["טכנאי מזגנים", "mizug-avir"],
  ])("reads %s as %s", (text, trade) => {
    expect(readProblem(text).trade).toBe(trade);
  });

  it("lets the air conditioner win over water words when both appear", () => {
    expect(readProblem("מים נוזלים מהמזגן על הקיר").trade).toBe("mizug-avir");
  });

  it.each([
    ["אימסטלטור", "instalator"],
    ["אינסטלאטור דחוף", "instalator"],
    ["צריך חשנלאי", "chashmal"],
    ["האסלה סתומע", "instalator"],
  ])("reads the typo %s as %s", (text, trade) => {
    expect(readProblem(text).trade).toBe(trade);
  });

  it("lets a word spelled right beat a typo", () => {
    expect(readProblem("המזגן נוזל ליד הצינור הציבורי").trade).toBe("mizug-avir");
  });

  it("returns no trade for words it does not know", () => {
    expect(readProblem("משהו מוזר קורה בבית").trade).toBeNull();
  });

  it("ignores niqqud and quotes", () => {
    expect(readProblem("הַמַּזְגָּן מְטַפְטֵף").trade).toBe("mizug-avir");
  });

  it("reads urgency: today, flexible, or this week", () => {
    expect(readProblem("נזילה, דחוף!").urgency).toBe("today");
    expect(readProblem("לא דחוף, מתי שנוח").urgency).toBe("flexible");
    expect(readProblem("רוצה התקנה חדשה של מזגן").urgency).toBe("flexible");
    expect(readProblem("השקע במטבח לא עובד").urgency).toBe("this_week");
    // "always" (תמיד) holds the letters of "at once" (מיד) and must not make it urgent.
    expect(readProblem("השלט של המזגן תמיד נתקע").urgency).toBe("this_week");
  });

  it("warns about gas, sparks and floods, and makes them urgent", () => {
    expect(readProblem("יש ריח של גז במטבח")).toMatchObject({ safety: "gas", urgency: "today" });
    expect(readProblem("יצאו ניצוצות מהשקע")).toMatchObject({ safety: "electric", trade: "chashmal" });
    expect(readProblem("צינור פרץ ויש הצפה")).toMatchObject({ safety: "flood", trade: "instalator" });
  });
});
