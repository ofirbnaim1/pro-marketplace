// "What happened?" on the home page (direction A of the 2026-12 design study): the customer describes the problem in
// their own words and the app guesses the trade and how urgent it is. This is the free version: Hebrew keywords run
// in the browser, so nothing leaves the device and nothing is billed (ADR-0021). A language-model version can replace
// `readProblem` later without changing the screen.
import type { InquiryUrgency } from "../inquiries/inquiries";

/** The launch trades' slugs (docs/52 section 3); a word list per trade below. */
export type IntakeTrade = "mizug-avir" | "instalator" | "chashmal";

/** A danger the customer should act on before calling anyone. */
export type IntakeSafety = "gas" | "electric" | "flood";

export interface ProblemReading {
  /** The trade the words point to; null when none or a tie. */
  trade: IntakeTrade | null;
  urgency: InquiryUrgency;
  safety: IntakeSafety | null;
}

/** [stem, weight]: a stem matches inside a word, so Hebrew prefixes (ה, ו, ב, ל, מ, ש) and plurals still match. */
const tradeWords: Record<IntakeTrade, ReadonlyArray<readonly [string, number]>> = {
  "mizug-avir": [
    ["מזגן", 3],
    ["מזגנ", 3],
    ["מיזוג", 3],
    ["מדחס", 3],
    ["מעבה", 2],
    ["גז למזג", 3],
    ["לא מקרר", 2],
    ["לא מחמם", 1],
    ["קירור", 1],
    ["שלט", 1],
  ],
  instalator: [
    ["נזיל", 2],
    ["דולף", 2],
    ["דליפ", 1],
    ["צינור", 2],
    ["צנרת", 2],
    ["ברז", 3],
    ["כיור", 3],
    ["אסלה", 3],
    ["ניאגרה", 3],
    ["סתימ", 3],
    ["סתום", 2],
    ["ביוב", 3],
    ["מקלחת", 2],
    ["אמבט", 2],
    ["דוד שמש", 3],
    ["הדוד", 2],
    ["מים חמים", 2],
    ["לחץ מים", 3],
    ["שעון מים", 3],
    ["רטיבות", 2],
    ["הצפה", 2],
    ["מוצף", 2],
  ],
  chashmal: [
    ["חשמל", 3],
    ["קצר", 3],
    ["פקק", 3],
    ["מפסק", 3],
    ["שקע", 3],
    ["תקע", 2],
    ["לוח החשמל", 3],
    ["פחת", 3],
    ["הארקה", 3],
    ["נורה", 2],
    ["נורות", 2],
    ["תאורה", 2],
    ["מנורה", 2],
    ["ניצוץ", 2],
    ["מתג", 2],
    ["אין זרם", 3],
  ],
};

const todayWords = [
  "דחוף",
  "עכשיו",
  "מיידי",
  "היום",
  "הצפה",
  "מוצף",
  "פרץ",
  "ניצוץ",
  "עשן",
  "שרוף",
  "אין חשמל",
  "אין מים",
  "אין זרם",
  "קצר",
  "פקק קופץ",
];
const flexibleWords = [
  "לא דחוף",
  "מתי שנוח",
  "בחודש הבא",
  "בשבועות הקרובים",
  "מתכננ",
  "שיפוץ",
  "הצעת מחיר",
  "התקנה חדשה",
];

const safetyWords: ReadonlyArray<readonly [IntakeSafety, readonly string[]]> = [
  ["gas", ["ריח של גז", "ריח גז", "דליפת גז", "מריח גז"]],
  ["electric", ["ניצוץ", "עשן", "ריח שרוף", "ריח של שרוף", "התחשמל", "מכת חשמל", "נשרף"]],
  ["flood", ["הצפה", "מוצף", "פרץ צינור", "צינור פרץ", "מים בכל"]],
];

/** Niqqud, quotes and final letters out; the stems above go through the same, so both are written alike. */
function normalise(text: string): string {
  return text
    .replace(/[\u0591-\u05C7]/g, "")
    .replace(/[״"׳'`]/g, "")
    .replace(/[ךםןףץ]/g, (letter) => finalToRegular[letter] ?? letter)
    .replace(/\s+/g, " ")
    .trim();
}

/** Final letters read as regular ones, so "ניצוץ" matches "ניצוצות" and "מזגן" matches "מזגנים". */
const finalToRegular: Record<string, string> = { ך: "כ", ם: "מ", ן: "נ", ף: "פ", ץ: "צ" };

const has = (text: string, stem: string) => text.includes(normalise(stem));

/** Reads a problem described in free Hebrew text: the likely trade, the urgency and any safety warning. */
export function readProblem(input: string): ProblemReading {
  const text = normalise(input);
  const scores = (Object.keys(tradeWords) as IntakeTrade[]).map((trade) => ({
    trade,
    score: tradeWords[trade].reduce((sum, [stem, weight]) => (has(text, stem) ? sum + weight : sum), 0),
  }));
  scores.sort((a, b) => b.score - a.score);
  const [first, second] = scores;
  const trade = first && first.score > 0 && first.score !== second?.score ? first.trade : null;

  const safety = safetyWords.find(([, stems]) => stems.some((stem) => has(text, stem)))?.[0] ?? null;
  const flexible = flexibleWords.some((stem) => has(text, stem));
  const urgent = safety !== null || todayWords.some((stem) => has(text, stem));
  // "לא דחוף" holds the word "דחוף": the customer's "not urgent" wins over the urgent stem inside it.
  const urgency: InquiryUrgency = flexible ? "flexible" : urgent ? "today" : "this_week";

  return { trade, urgency: safety ? "today" : urgency, safety };
}

/** What the customer should do first, before a professional arrives. */
export const safetyAdvice: Record<IntakeSafety, string> = {
  gas: "מריחים גז? אל תדליקו אש או חשמל, פתחו חלונות, צאו מהבית והתקשרו לכבאות ב־102.",
  electric: "יש ניצוצות, עשן או ריח שרוף? אם זה בטוח, הורידו את המפסק הראשי בלוח החשמל, ואל תגעו במכשיר. בשריפה: 102.",
  flood: "יש הצפה? סגרו את הברז הראשי של הבית, והרחיקו מכשירי חשמל מהמים.",
};

/** The examples under the box: one per launch trade, in the customer's words. */
export const problemExamples = ["המזגן בסלון מטפטף מים", "יש קצר והפקק קופץ", "נזילה מתחת לכיור במטבח"];

/** A reading together with the words it was read from (they go into the contact form). */
export interface IntakeAnswer extends ProblemReading {
  text: string;
}
