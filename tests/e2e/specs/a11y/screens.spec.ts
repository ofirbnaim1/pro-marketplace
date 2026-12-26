import { appendFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "../../support/axe";
import { measureFit, SCREENS } from "../../support/screens";
import { demo, demoState, localAdmin, localClient, localStackUp, signInLocally } from "../../support/local-stack";

// A11Y-1 (IS 5568, WCAG 2.1 AA): every customer, professional and operator screen of the local stack at 360 and
// 1280 px with axe, plus the checks axe cannot make: the page language and direction, a main landmark and one h1,
// and reflow at 320 px (WCAG 1.4.10, the width of a 1280 px screen at 400% zoom; 200% zoom is 640 px, in between).
// Needs `pnpm dev:all`; skips when its API does not answer. E2E_A11Y_REPORT=<file> also writes every finding,
// moderate and minor ones too, as JSON lines.

const pro = `/o/${demo.business}`;
const reviewHash = demoState().reviewLink?.split("#")[1];

type Shot = [name: string, origin: string, path: string, subject: string | null];
const shots: Shot[] = [
  ["customer-home", localClient, "/", null],
  ["customer-home-signed-in", localClient, "/", demo.customer],
  ["results", localClient, "/mizug-avir/raanana", null],
  ["business-page", localClient, `/p/${demo.business}`, null],
  ["contact-form", localClient, `/p/${demo.business}/contact`, demo.customer],
  ["my-inquiries", localClient, "/me/inquiries", demo.customer],
  ["customer-profile", localClient, "/me", demo.customer],
  ["customer-notifications", localClient, "/me/notifications", demo.customer],
  ["customer-sign-in", localClient, "/login", null],
  ["customer-accessibility", localClient, "/accessibility", null],
  ["customer-not-found", localClient, "/p/no-such-business", null],
  ...(reviewHash ? ([["review-link", localClient, `/r#${reviewHash}`, demo.customer]] as Shot[]) : []),
  ["console-sign-in", localAdmin, "/login", null],
  ["console-accessibility", localAdmin, "/accessibility", null],
  ["console-today", localAdmin, `${pro}/today`, demo.pro],
  ["console-inquiries", localAdmin, `${pro}/inquiries`, demo.pro],
  ["console-reviews", localAdmin, `${pro}/reviews`, demo.pro],
  ["console-business-page", localAdmin, `${pro}/business`, demo.pro],
  ["console-billing", localAdmin, `${pro}/billing`, demo.pro],
  ["console-settings", localAdmin, `${pro}/settings`, demo.pro],
  ["console-help", localAdmin, `${pro}/help`, demo.pro],
  ["console-verification", localAdmin, `/o/${demo.business2}/verification`, demo.pro2],
  ["console-onboarding", localAdmin, `/o/${demo.business2}/start`, demo.pro2],
  ["operator-sign-in", localAdmin, "/operator/login", null],
  ["operator-home", localAdmin, "/operator", demo.operator],
  ["operator-verifications", localAdmin, "/operator/verifications", demo.operator],
  ["operator-reviews", localAdmin, "/operator/reviews", demo.operator],
  ["operator-subscriptions", localAdmin, "/operator/subscriptions", demo.operator],
];

const widths = [
  { width: 360, height: 780, touch: true },
  { width: 1280, height: 800, touch: false },
];

test.beforeAll(async () => {
  test.skip(!(await localStackUp()), "The local stack is not running (pnpm dev:all).");
});

async function open(page: Page, origin: string, path: string, subject: string | null): Promise<void> {
  await signInLocally(page, origin, subject);
  await page.goto(origin + path);
  await page.waitForLoadState("networkidle").catch(() => undefined);
  // A demo person who has not accepted the terms yet meets the terms screen first; accepting is stored per account.
  const terms = page.getByRole("checkbox", { name: "קראתי את התקנון ואת מדיניות הפרטיות, והם מקובלים עליי" });
  if (await terms.isVisible()) {
    await terms.check();
    await page.getByRole("button", { name: "המשך" }).click();
    await page.waitForLoadState("networkidle").catch(() => undefined);
  }
  await expect(page.locator("[aria-busy='true'], .tp-skeleton")).toHaveCount(0, { timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

for (const size of widths) {
  test.describe(`${size.width} px`, () => {
    test.use({
      viewport: { width: size.width, height: size.height },
      isMobile: size.touch,
      hasTouch: size.touch,
      locale: "he-IL",
      timezoneId: "Asia/Jerusalem",
    });

    for (const [name, origin, path, subject] of shots) {
      test(name, async ({ page }, testInfo) => {
        await open(page, origin, path, subject);

        // Hebrew, right to left, for screen readers and for the reading order.
        await expect(page.locator("html")).toHaveAttribute("lang", "he");
        await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
        // One main landmark and a top heading, so a screen reader can jump to the content.
        await expect(page.locator("main, [role='main']").first()).toBeAttached();
        expect(await page.locator("h1").count(), `${name}: one h1`).toBeGreaterThanOrEqual(1);

        const report = process.env.E2E_A11Y_REPORT;
        if (report) {
          const all = await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
            .analyze();
          for (const violation of all.violations) {
            appendFileSync(
              report,
              JSON.stringify({
                screen: `${name}-${size.width}`,
                id: violation.id,
                impact: violation.impact,
                help: violation.help,
                nodes: violation.nodes.slice(0, 6).map((node) => [node.target.join(" "), node.failureSummary]),
              }) + "\n",
            );
          }
        }
        await expectNoSeriousA11yViolations(page, testInfo, `${name}-${size.width}`);

        // Touch targets on a phone: under 24 px fails (WCAG 2.2 2.5.8); under 44 px (the design system's floor) is
        // noted on the report.
        if (size.touch) {
          const fit = await measureFit(page, SCREENS[0]!);
          const tooSmall = fit.smallTargets.filter((target) => {
            const [width, height] = target.split(" ")[0]!.split("x").map(Number);
            return (width ?? 0) < 24 || (height ?? 0) < 24;
          });
          for (const target of fit.smallTargets)
            testInfo.annotations.push({ type: "touch target under 44px", description: `${name}: ${target}` });
          if (report && fit.smallTargets.length)
            appendFileSync(
              report,
              JSON.stringify({ screen: `${name}-360`, id: "touch-44", nodes: fit.smallTargets }) + "\n",
            );
          expect.soft(tooSmall, `${name}: touch targets under 24 px`).toEqual([]);
        }
      });
    }
  });
}

test.describe("reflow at 320 px (zoom)", () => {
  test.use({ viewport: { width: 320, height: 640 }, locale: "he-IL" });
  for (const [name, origin, path, subject] of shots) {
    test(name, async ({ page }) => {
      await open(page, origin, path, subject);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${name} scrolls sideways at 320 px`).toBeLessThanOrEqual(1);
    });
  }
});
