import { readFileSync, statSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import { test as base, expect, type BrowserContext, type Page, type TestInfo } from "@playwright/test";
import { runTag, stackLog } from "./env";

/**
 * Helpers for the journeys (specs/journeys): one browser context per person (customer, professional, operator), all at
 * the project's width, so a journey moves between the people the way it did in the hand-run QA of 2026-12-25.
 */

/** The project's width: 360 (a phone, touch) or 1280 (a computer). D15: every journey runs at both. */
export function widthOf(testInfo: TestInfo): number {
  return testInfo.project.use.viewport?.width ?? 1280;
}

/**
 * The journeys' `test`: `person()` opens a new person in the browser (their own context: cookies, storage, cache),
 * sized like the project (phone or computer) and in Hebrew. Every context it opened is closed after the test, so a
 * long run does not pile up browser memory.
 */
export const test = base.extend<{ person: () => Promise<Page> }>({
  person: async ({ browser }, use, testInfo) => {
    const contexts: BrowserContext[] = [];
    await use(async () => {
      const options = testInfo.project.use;
      const context = await browser.newContext({
        viewport: options.viewport,
        isMobile: options.isMobile,
        hasTouch: options.hasTouch,
        locale: "he-IL",
        timezoneId: "Asia/Jerusalem",
      });
      contexts.push(context);
      return context.newPage();
    });
    for (const context of contexts) await context.close();
  },
});
export { expect };

/**
 * An Israeli mobile number of its own for this run, width and role (`0500` and six digits: a range libphonenumber
 * accepts as mobile; 050-1234567 itself is not one). `slot` is one digit, 1 to 9.
 */
export function phoneFor(testInfo: TestInfo, slot: number): string {
  const width = widthOf(testInfo) < 600 ? 3 : 1;
  return `0500${runTag}${width}${slot}`;
}

/** `0500123456` as the API writes it in the code line: `050-0123456`. */
const national = (phone: string) => `${phone.slice(0, 3)}-${phone.slice(3)}`;

/** Where the stack log ends now, so {@link phoneCode} reads only codes sent after this point. */
export function logMark(): number {
  try {
    return statSync(stackLog).size;
  } catch {
    return 0;
  }
}

/** The sign-in code the API wrote to its log for `phone` after `mark` (the local code sender, no WhatsApp). */
export async function phoneCode(phone: string, mark: number): Promise<string> {
  const pattern = new RegExp(`LOCAL PHONE SIGN-IN CODE for ${national(phone)}: (\\d{6})`, "g");
  let code: string | undefined;
  await expect
    .poll(
      () => {
        const text = readFileSync(stackLog).subarray(mark).toString("utf8");
        code = [...text.matchAll(pattern)].at(-1)?.[1];
        return code;
      },
      { message: `the sign-in code for ${phone} in ${stackLog}`, timeout: 20_000 },
    )
    .toBeTruthy();
  return code!;
}

/**
 * Phone sign-in from the app's sign-in screen (M-6): the number, the code from the API log, and for a new customer
 * the first name. Works in both apps; the console asks no name.
 */
/**
 * The terms screen that follows a first sign-in (and a newer terms version): tick the unticked box and go on. A person
 * who is not asked (already accepted, or the gate stays out of the way) costs a short wait, not a failure.
 */
export async function acceptTermsIfAsked(page: Page): Promise<void> {
  const box = page.getByRole("checkbox", { name: "קראתי את התקנון ואת מדיניות הפרטיות, והם מקובלים עליי" });
  try {
    await box.waitFor({ state: "visible", timeout: 7_000 });
  } catch {
    return;
  }
  await box.check();
  await page.getByRole("button", { name: "המשך" }).click();
  await expect(box).toBeHidden();
}

export async function signInWithPhone(
  page: Page,
  phone: string,
  firstName?: string,
  options: { acceptTerms?: boolean } = {},
): Promise<void> {
  await page.getByRole("textbox", { name: "מספר נייד" }).fill(phone);
  const mark = logMark();
  await page.getByRole("button", { name: "שליחת קוד" }).click();
  const firstDigit = page.getByRole("textbox", { name: "ספרה 1 מתוך 6" });
  await expect(firstDigit).toBeVisible();
  // Typing the whole code into the first box fills all six, as a paste does.
  await firstDigit.fill(await phoneCode(phone, mark));
  if (firstName) {
    await page.getByRole("textbox", { name: "שם פרטי" }).fill(firstName);
    await page.getByRole("button", { name: "המשך" }).click();
  }
  if (options.acceptTerms ?? true) await acceptTermsIfAsked(page);
}

/**
 * The local sign-in page (PROMARKET_LOCAL_SIGN_IN) that stands in for the Cognito Hosted UI: the email way in, then a
 * demo person by name. `who` matches the person's button, e.g. /אבי – בעל מקצוע/.
 */
export async function signInAsDemo(page: Page, origin: string, who: RegExp): Promise<void> {
  await page.goto(`${origin}/login?method=email`);
  await page.getByRole("button", { name: "התחברות" }).click();
  await page.getByRole("button", { name: who }).click();
  await page.waitForURL((url) => !/^\/(local-auth|auth\/callback|login)/.test(url.pathname), { waitUntil: "commit" });
  await acceptTermsIfAsked(page);
}

/**
 * The ProMarket team's own sign-in (task OPS-1): /operator/login, then the operator pool's stand-in on the local sign-in
 * page, which offers only the demo operator. Lands on `returnTo` (an operator screen).
 */
export async function signInAsOperator(
  page: Page,
  origin: string,
  returnTo = "/operator/verifications",
): Promise<void> {
  await page.goto(`${origin}${returnTo}`);
  await page.waitForURL((url) => url.pathname === "/operator/login");
  await expect(page.getByRole("heading", { level: 1, name: "כניסת צוות ProMarket" })).toBeVisible();
  await page.getByRole("button", { name: "התחברות לצוות" }).click();
  await page.getByRole("button", { name: demoOperator }).click();
  await page.waitForURL((url) => url.pathname === returnTo, { waitUntil: "commit" });
}

export const demoPro = /אבי – בעל מקצוע/;
export const demoOperator = /צוות ProMarket – מפעיל/;

/** D15: nothing widens the page past the screen (a phone would scroll sideways). */
export async function expectFitsWidth(page: Page): Promise<void> {
  const width = page.viewportSize()?.width ?? 0;
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
    `${page.url()} fits ${width}px`,
  ).toBeLessThanOrEqual(width);
}

/** A small real PNG (a gradient), made here so no picture file lives in the repo. */
export function workPicture(width = 96, height = 72): Buffer {
  const rows: Buffer[] = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3);
    for (let x = 0; x < width; x++) {
      row[1 + x * 3] = (x * 3) & 255;
      row[2 + x * 3] = (y * 3) & 255;
      row[3 + x * 3] = 160;
    }
    rows.push(row);
  }
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.concat(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** "2 ביקורות" / "ביקורת אחת" in a text, as a number (0 when there are none yet). */
export function reviewCount(text: string): number {
  if (/ביקורת אחת/.test(text)) return 1;
  return Number(/(\d+) ביקורות/.exec(text)?.[1] ?? 0);
}
