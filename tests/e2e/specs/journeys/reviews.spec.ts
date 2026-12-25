import type { Page } from "@playwright/test";
import { adminUrl, clientUrl, runTag } from "../../support/env";
import {
  demoPro,
  expectFitsWidth,
  phoneFor,
  reviewCount,
  signInAsDemo,
  signInAsOperator,
  signInWithPhone,
  widthOf,
  expect,
  test,
} from "../../support/journeys";

// Journeys R and O of the hand-run QA of 2026-12-25 (r* and o04): the professional sends a review link, the customer
// signs in by phone and writes the review, which shows on the business page and in the directory; the professional
// reports it and the operator hides it. At 360 px and at 1280 px (D15).

const business = { slug: "demo-kor-hasharon", name: "קור השרון מיזוג אוויר" };

test("reviews: review link, verified review on the page and in the directory, report and operator moderation", async ({
  person,
}, testInfo) => {
  const width = widthOf(testInfo);
  const phone = phoneFor(testInfo, 2);
  const customerName = width < 600 ? "רוני" : "שירה";
  const text = `הגיע בזמן ועבד נקי (${runTag}-${width}).`;
  const pro = await person();
  const customer = await person();

  // The public reads are cacheable (the directory for 60 s, a business page for 5 minutes), so each look after a change
  // is a new visitor's, the way another customer would see it.
  const directoryCard = (page: Page) =>
    page
      .getByRole("list", { name: "בעלי מקצוע" })
      .getByRole("article")
      .filter({ has: page.getByRole("heading", { name: business.name }) });
  const visitor = await person();
  await visitor.goto(`${clientUrl}/mizug-avir/raanana`);
  const before = reviewCount(await directoryCard(visitor).innerText());

  let link = "";
  await test.step("the professional creates a review link", async () => {
    await signInAsDemo(pro, adminUrl, demoPro);
    await pro.goto(`${adminUrl}/o/${business.slug}/reviews`);
    await pro.getByRole("button", { name: "בקשות ביקורת" }).click();
    await pro.getByRole("textbox", { name: "הטלפון של הלקוח" }).fill(phone);
    await pro.getByRole("textbox", { name: "שם הלקוח" }).fill(customerName);
    await pro.getByRole("button", { name: "יצירת קישור" }).click();
    const dialog = pro.getByRole("dialog", { name: "הקישור מוכן" });
    link = await dialog.getByRole("textbox", { name: "או העתיקו את הקישור" }).inputValue();
    expect(link).toMatch(/\/r#[\w-]{20,}$/);
    await expectFitsWidth(pro);
    await dialog.getByRole("button", { name: "סיום" }).click();
    await expect(pro.getByRole("region", { name: "בקשות שנשלחו" })).toContainText(customerName);
  });

  await test.step("the customer opens the link and signs in by phone", async () => {
    await customer.goto(link.replace(/^https?:\/\/[^/]+/, clientUrl));
    await expect(customer.getByRole("heading", { level: 1 })).toContainText(business.name);
    await customer.getByRole("button", { name: "כניסה או הרשמה עם הטלפון" }).click();
    await signInWithPhone(customer, phone, customerName);
    await expect(customer).toHaveURL(/\/r$/);
  });

  await test.step("the customer writes the review", async () => {
    for (const topic of ["איכות העבודה", "מחיר", "עמידה בזמנים", "יחס ושירות"]) {
      // The radio is visually replaced by a star; its label takes the tap.
      await customer
        .getByRole("group", { name: topic })
        .getByRole("radio", { name: "5 מתוך 5" })
        .check({ force: true });
    }
    await customer.getByRole("textbox", { name: "מה תרצו לספר?" }).fill(text);
    await expectFitsWidth(customer);
    await customer.getByRole("button", { name: "פרסום הביקורת" }).click();
    await expect(customer.getByRole("heading", { level: 1, name: "תודה! הביקורת פורסמה" })).toBeVisible();
  });

  await test.step("the review and the new count are on the business page", async () => {
    await customer.getByRole("link", { name: "לעמוד העסק" }).click();
    await expect(customer).toHaveURL(new RegExp(`/p/${business.slug}$`));
    const reviews = customer.getByRole("region", { name: "ביקורות" });
    await expect(reviews).toContainText(text);
    await expect(reviews.getByRole("listitem").filter({ hasText: text })).toContainText("בהזמנת העסק");
    await expect.poll(async () => reviewCount(await reviews.innerText())).toBe(before + 1);
    await expectFitsWidth(customer);
  });

  await test.step("and in the directory", async () => {
    const next = await person();
    await next.goto(`${clientUrl}/mizug-avir/raanana`);
    await expect.poll(async () => reviewCount(await directoryCard(next).innerText())).toBe(before + 1);
    await expect(directoryCard(next).getByRole("img", { name: /מתוך 5/ })).toBeVisible();
  });

  await test.step("the professional reports the review", async () => {
    await pro.goto(`${adminUrl}/o/${business.slug}/reviews`);
    const review = pro.getByRole("article").filter({ hasText: text });
    await expect(review).toBeVisible();
    await review.getByRole("button", { name: "דיווח" }).click();
    const dialog = pro.getByRole("dialog", { name: "דיווח על ביקורת" });
    await dialog.getByRole("textbox", { name: "פרטים לצוות" }).fill("בדיקת e2e: דיווח לתור המפעיל");
    await dialog.getByRole("button", { name: "שליחת הדיווח" }).click();
    await expect(dialog).toBeHidden();
    await expect(review).toContainText("הדיווח שלך בבדיקה");
  });

  await test.step("the operator hides it from the report queue", async () => {
    const operator = await person();
    // The team's own sign-in (OPS-1): /operator/login and the operator pool, not the console's.
    await signInAsOperator(operator, adminUrl, "/operator/reviews");
    await expect(operator.getByRole("heading", { level: 1, name: "דיווחים על ביקורות" })).toBeVisible();
    const reported = operator.getByRole("row").filter({ hasText: text });
    await expectFitsWidth(operator);
    await reported.getByRole("button", { name: "פתיחה והחלטה" }).click();
    const dialog = operator.getByRole("dialog", { name: business.name });
    await expect(dialog).toContainText("בדיקת e2e: דיווח לתור המפעיל");
    await dialog.getByRole("button", { name: "הסתרה" }).click();
    await dialog.getByRole("button", { name: "כן, להסתיר" }).click();
    await expect(operator.getByRole("region", { name: "הודעות" })).toContainText("הביקורת הוסתרה");
    await expect(reported).toBeHidden();
  });

  await test.step("the hidden review is gone from the business page", async () => {
    const next = await person();
    await next.goto(`${clientUrl}/p/${business.slug}`);
    const reviews = next.getByRole("region", { name: "ביקורות" });
    await expect(reviews.getByRole("list")).toBeVisible();
    await expect(reviews).not.toContainText(text);
    await expect.poll(async () => reviewCount(await reviews.innerText())).toBe(before);
  });
});
