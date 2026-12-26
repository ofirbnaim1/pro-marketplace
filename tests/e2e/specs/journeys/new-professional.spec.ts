import type { Page } from "@playwright/test";
import { adminUrl, clientUrl, runTag } from "../../support/env";
import {
  expectFitsWidth,
  phoneFor,
  signInAsOperator,
  signInWithPhone,
  widthOf,
  workPicture,
  expect,
  test,
} from "../../support/journeys";

// Journeys N, B and O of the hand-run QA of 2026-12-25 (n*, b*, o02-o08): a new professional signs up by phone, opens
// a business and goes through onboarding, pays through the fake checkout, and is listed once the operator approves the
// verification. A customer writes to them; at the renewal the saved card is declined, the subscription is past_due,
// the operator sees it in the subscriptions queue and the owner sees the banner. At 360 px and at 1280 px (D15).

test("new professional: onboarding, fake checkout, operator approval, listed; failed renewal shows the past_due banner", async ({
  person,
}, testInfo) => {
  const width = widthOf(testInfo);
  const slug = `e2e-plumber-${runTag}-${width}`;
  const name = `אינסטלציה לבדיקה ${runTag} ${width}`;
  const pro = await person();
  const operator = await person();
  const results = `${clientUrl}/instalator/raanana`;
  const listedCard = (page: Page) => page.getByRole("list", { name: "בעלי מקצוע" }).getByRole("link", { name });
  // The directory is cacheable for 60 s: each look after a change is a new visitor's.
  const visitor = async () => {
    const page = await person();
    await page.goto(results);
    await expect(page.getByRole("list", { name: "בעלי מקצוע" })).toBeVisible();
    return page;
  };
  let customer: Page;

  await test.step("sign up by phone in the console and open a business", async () => {
    await pro.goto(adminUrl);
    await expect(pro).toHaveURL(/\/login/);
    await signInWithPhone(pro, phoneFor(testInfo, 3));
    await expect(pro).toHaveURL(/\/select-organization$/);
    const create = pro.getByRole("region", { name: "פתיחת עסק חדש" });
    await create.getByRole("textbox", { name: "שם העסק" }).fill(name);
    await create.getByRole("textbox", { name: "כתובת דף העסק" }).fill(slug);
    await expectFitsWidth(pro);
    await create.getByRole("button", { name: "פתיחת העסק והמשך להקמה" }).click();
    await expect(pro).toHaveURL(new RegExp(`/o/${slug}/start`));
    await expect(pro.getByRole("heading", { level: 1, name: "הקמת העסק ב־ProMarket" })).toBeVisible();
  });

  await test.step("onboarding: details, trades and cities, prices skipped, a work picture", async () => {
    await pro
      .getByRole("textbox", { name: "על העסק" })
      .fill("אינסטלציה כללית, תיקוני נזילות והתקנת דודים. עבודה נקייה.");
    await pro.getByRole("textbox", { name: "שנות ניסיון" }).fill("7");
    await pro.getByRole("button", { name: "שמירה והמשך" }).click();
    await expect(pro).toHaveURL(/step=areas/);
    await pro.getByRole("checkbox", { name: "אינסטלציה" }).check();
    await pro.getByRole("checkbox", { name: "רעננה" }).check();
    await pro.getByRole("button", { name: "שמירה והמשך" }).click();
    await expect(pro).toHaveURL(/step=prices/);
    await pro.getByRole("button", { name: "דילוג, אמלא אחר כך" }).click();
    await expect(pro).toHaveURL(/step=pictures/);
    // The design system's upload button opens this input; Playwright hands it the file directly.
    await pro
      .getByTestId("business-pictures-input")
      .setInputFiles({ name: "work.png", mimeType: "image/png", buffer: workPicture() });
    await expect(
      pro.getByRole("list", { name: "התמונות לפי הסדר" }).getByRole("img", { name: "תמונה 1" }),
    ).toBeVisible();
    await expectFitsWidth(pro);
    await pro.getByRole("button", { name: "המשך", exact: true }).click();
    await expect(pro).toHaveURL(/step=verification/);
  });

  await test.step("onboarding: send the business for verification", async () => {
    await pro.getByRole("link", { name: "שליחת פרטים לאימות" }).click();
    await expect(pro).toHaveURL(new RegExp(`/o/${slug}/verification$`));
    await pro.getByRole("textbox", { name: "מספר עוסק או ח.פ." }).fill("514000931");
    await pro.getByRole("button", { name: "שליחה לאימות" }).click();
    await expect(pro.getByRole("region", { name: "מצב האימות" })).toContainText("הפרטים נשלחו");
  });

  await test.step("choose the professional plan and pay in the fake checkout with a card whose renewals fail", async () => {
    await pro.goto(`${adminUrl}/o/${slug}/billing`);
    await expect(pro.getByRole("region", { name: "חודש ניסיון" })).toBeVisible();
    await pro.getByRole("article", { name: "מקצועי" }).getByRole("button", { name: "בחירה ותשלום" }).click();
    await expect(pro).toHaveURL(/\/pay\/fake\//);
    await expect(pro.getByRole("heading", { level: 1, name: "תשלום מאובטח" })).toBeVisible();
    await expectFitsWidth(pro);
    await pro.getByRole("checkbox", { name: "לשמור כרטיס שהחידושים הבאים שלו ייכשלו" }).check({ force: true });
    await pro.getByRole("button", { name: "תשלום מוצלח" }).click();
    await expect(pro).toHaveURL(new RegExp(`/o/${slug}/billing`));
    await expect(pro.getByRole("region", { name: "מקצועי" })).toContainText("פעיל");
    await expect(pro.getByRole("list", { name: "תשלומים" })).toContainText("שולם");
  });

  await test.step("not in the directory before the operator approves", async () => {
    const page = await visitor();
    await expect(page.getByRole("heading", { level: 1, name: "אינסטלציה ברעננה" })).toBeVisible();
    await expect(listedCard(page)).toHaveCount(0);
  });

  await test.step("the operator approves the verification", async () => {
    // The team's own sign-in (OPS-1): /operator/login and the operator pool, not the console's.
    await signInAsOperator(operator, adminUrl, "/operator/verifications");
    await expect(operator.getByRole("heading", { level: 1, name: "אימות עסקים" })).toBeVisible();
    await operator.getByRole("row").filter({ hasText: name }).getByRole("button", { name: "פתיחה ובדיקה" }).click();
    const dialog = operator.getByRole("dialog", { name });
    await expect(dialog).toContainText("514000931");
    await expectFitsWidth(operator);
    await dialog.getByRole("button", { name: "אישור" }).click();
    await expect(dialog).toBeHidden();
    await expect(operator.getByRole("row").filter({ hasText: name })).toHaveCount(0);
  });

  await test.step("the business is published: in the directory and on its public page", async () => {
    customer = await visitor();
    await expect(listedCard(customer)).toBeVisible();
    await listedCard(customer).click();
    await expect(customer).toHaveURL(new RegExp(`/p/${slug}$`));
    await expect(customer.getByRole("heading", { level: 1, name })).toBeVisible();
    await expect(customer.getByText("עסק מאומת").first()).toBeVisible();
  });

  await test.step("a customer writes to the new business (so the renewal is charged, not credited)", async () => {
    // docs/53 section 4: a period without a relevant inquiry earns a free month instead of a charge.
    await customer.getByRole("link", { name: "שליחת פנייה" }).click();
    await customer.getByRole("textbox", { name: "מה צריך לעשות?" }).fill("נזילה מתחת לכיור במטבח.");
    await customer.getByRole("button", { name: "המשך" }).click();
    // A business in one city skips the "where and when" step; otherwise the city is a button.
    const lastStep = customer.getByRole("heading", { level: 2, name: "בדיקה ושליחה" });
    const city = customer.getByRole("group", { name: "עיר" });
    await expect(lastStep.or(city)).toBeVisible();
    if (await city.isVisible()) {
      await city.getByRole("button", { name: "רעננה" }).click();
      await customer.getByRole("button", { name: "המשך" }).click();
    }
    await customer.getByRole("button", { name: "התחברות ושליחה" }).click();
    await signInWithPhone(customer, phoneFor(testInfo, 4), width < 600 ? "אורי" : "דנית");
    await customer.getByRole("button", { name: "שליחת הפנייה" }).click();
    await expect(customer).toHaveURL(/\/me\/inquiries\/[0-9a-f-]+$/);
  });

  await test.step("operator subscriptions: the renewal comes due and the saved card is declined", async () => {
    await operator.goto(`${adminUrl}/operator/subscriptions`);
    await expect(operator.getByRole("heading", { level: 1, name: "מנויים" })).toBeVisible();
    const card = operator.getByRole("article", { name });
    await expect(card).toContainText("פעיל");
    await expect(card).toContainText("כרטיס שמור (fake)");
    await expectFitsWidth(operator);
    await card.getByRole("button", { name: "להגיע לחידוש" }).click();
    await expect(card).toContainText("ממתין לתשלום");
    await expect(card).toContainText("סוף החסד");
    // The "waiting for payment" filter lists it.
    await operator.getByRole("group", { name: "סינון לפי מצב" }).getByRole("button", { name: "ממתינים" }).click();
    await expect(operator.getByRole("article", { name })).toBeVisible();
  });

  await test.step("the owner sees the past_due banner in the console and on the billing page", async () => {
    await pro.goto(`${adminUrl}/o/${slug}/today`);
    const banner = pro.getByRole("status").filter({ hasText: "החיוב האחרון של המנוי נכשל" });
    await expect(banner).toBeVisible();
    await expectFitsWidth(pro);
    await banner.getByRole("link", { name: "למנוי ולתשלום" }).click();
    await expect(pro).toHaveURL(new RegExp(`/o/${slug}/billing$`));
    await expect(pro.getByRole("status").filter({ hasText: "החיוב האחרון נכשל" })).toBeVisible();
    // A failed renewal blocks nothing: the business stays in the directory during the grace period.
    await expect(listedCard(await visitor())).toBeVisible();
  });
});
