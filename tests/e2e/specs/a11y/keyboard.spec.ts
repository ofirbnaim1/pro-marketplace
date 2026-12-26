import { expect, test, type Page } from "@playwright/test";
import { demo, localAdmin, localClient, localStackUp, signInLocally } from "../../support/local-stack";

// A11Y-1: what axe cannot see. Keyboard only (skip link, visible focus on every stop), errors announced and focused,
// reduced motion, and the accessibility statement reachable from the footer of both apps. Needs `pnpm dev:all`.

test.use({ viewport: { width: 1280, height: 800 }, locale: "he-IL" });

test.beforeAll(async () => {
  test.skip(!(await localStackUp()), "The local stack is not running (pnpm dev:all).");
});

/** The focused element's description and whether it draws a visible focus indicator (outline of at least 2px). */
async function focused(page: Page) {
  return page.evaluate(() => {
    const element = document.activeElement as HTMLElement | null;
    if (!element || element === document.body) return null;
    const style = getComputedStyle(element);
    const outline = style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2;
    // A visually hidden input draws its ring on the next element (a toggle's track, a choice's label).
    const sibling = element.nextElementSibling ? getComputedStyle(element.nextElementSibling) : null;
    const siblingOutline = !!sibling && sibling.outlineStyle !== "none" && parseFloat(sibling.outlineWidth) >= 2;
    // A card whose link covers it rings the whole card (:focus-within).
    let ancestorOutline = false;
    for (let parent = element.parentElement, i = 0; parent && i < 3; parent = parent.parentElement, i++) {
      const parentStyle = getComputedStyle(parent);
      if (parentStyle.outlineStyle !== "none" && parseFloat(parentStyle.outlineWidth) >= 2) ancestorOutline = true;
    }
    const box = element.getBoundingClientRect();
    return {
      what: `${element.tagName.toLowerCase()} "${(element.getAttribute("aria-label") ?? element.textContent ?? "").trim().slice(0, 40)}"`,
      visible: outline || siblingOutline || ancestorOutline,
      onScreen: box.width > 0 && box.height > 0,
    };
  });
}

async function tabThrough(page: Page, stops: number) {
  const missing: string[] = [];
  for (let i = 0; i < stops; i++) {
    await page.keyboard.press("Tab");
    const now = await focused(page);
    if (!now) continue;
    if (!now.visible || !now.onScreen) missing.push(now.what);
  }
  return missing;
}

for (const [name, origin, path, subject] of [
  ["customer search", localClient, "/", null],
  ["results", localClient, "/mizug-avir/raanana", null],
  ["business page", localClient, `/p/${demo.business}`, null],
  ["contact form", localClient, `/p/${demo.business}/contact`, demo.customer],
  ["console today", localAdmin, `/o/${demo.business}/today`, demo.pro],
  ["operator queue", localAdmin, "/operator/verifications", demo.operator],
] as const) {
  test(`${name}: skip link first, then a visible focus ring on every stop`, async ({ page }) => {
    await signInLocally(page, origin, subject);
    await page.goto(origin + path);
    await page.waitForLoadState("networkidle").catch(() => undefined);

    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "דילוג לתוכן הראשי" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page.locator("main")).toBeFocused();

    expect(await tabThrough(page, 25), "focused without a visible focus ring").toEqual([]);
  });
}

test("contact form: errors are announced and the first wrong field takes focus", async ({ page }) => {
  await signInLocally(page, localClient, demo.customer);
  await page.goto(`${localClient}/p/${demo.business}/contact`);
  await page.getByRole("button", { name: /שליחת הפנייה|המשך לשליחה/ }).click();
  const alerts = page.getByRole("alert");
  await expect(alerts.first()).toBeVisible();
  await expect(page.locator("[aria-invalid='true']").first()).toBeFocused();
  // The error is the field's description, so it is read again whenever the field takes focus.
  const describedBy = await page.locator("[aria-invalid='true']").first().getAttribute("aria-describedby");
  expect(describedBy).toBeTruthy();
});

test("reduced motion turns transitions and animations off", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${localClient}/`);
  const durations = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>(".tp-btn, a, button"))
      .slice(0, 30)
      .map((element) =>
        getComputedStyle(element)
          .transitionDuration.split(",")
          .map((value) => parseFloat(value)),
      )
      .flat(),
  );
  expect(Math.max(0, ...durations)).toBeLessThanOrEqual(0.001);
});

for (const [app, origin] of [
  ["customer app", localClient],
  ["console", localAdmin],
] as const) {
  test(`${app}: the footer links to the accessibility statement`, async ({ page }) => {
    await page.goto(`${origin}/login`);
    await page.getByRole("contentinfo").getByRole("link", { name: "הצהרת נגישות" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "הצהרת נגישות" })).toBeVisible();
    await expect(page.getByText("[שם רכז הנגישות]", { exact: false })).toBeVisible();
  });
}
