import { adminUrl, clientUrl, runTag } from "../../support/env";
import { chooseOption } from "../../support/select";
import {
  demoPro,
  expectFitsWidth,
  phoneFor,
  signInAsDemo,
  signInWithPhone,
  widthOf,
  expect,
  test,
} from "../../support/journeys";

// Journeys C and A of the hand-run QA of 2026-12-25 (docs/local-run/screenshots/journeys, c* and a*): a new customer
// finds a professional, writes to them, signs in by phone on the way, and chats; the professional answers in the
// console and marks the job won. At 360 px by touch and at 1280 px (projects journeys-360 and journeys-1280, D15).

const business = { slug: "demo-kor-hasharon", name: "קור השרון מיזוג אוויר" };

test("customer: search, business page, contact, phone sign-in, inquiry and chat; the professional replies and marks it won", async ({
  person,
}, testInfo) => {
  const width = widthOf(testInfo);
  const firstName = width < 600 ? "מיכל" : "נועם";
  const description = `המזגן בחדר השינה לא מקרר, צריך בדיקה (${runTag}-${width}).`;
  const reply = `שלום ${firstName}, אפשר להגיע מחר בבוקר.`;
  const followUp = `אפשר גם בשעות הערב (${runTag}-${width}).`;
  const customer = await person();

  await test.step("search by trade and city", async () => {
    await customer.goto(clientUrl);
    await expect(customer.getByRole("heading", { level: 1 })).toContainText("ספרו מה קרה");
    // The first load of a Vite dev server can paint the form before React handles it: repeat until it navigates.
    await expect(async () => {
      await chooseOption(customer.getByRole("combobox", { name: "תחום" }), "מיזוג אוויר");
      await chooseOption(customer.getByRole("combobox", { name: "עיר" }), "רעננה");
      await customer.getByRole("button", { name: "חיפוש" }).click();
      await expect(customer).toHaveURL(/\/mizug-avir\/raanana$/, { timeout: 3_000 });
    }).toPass({ timeout: 30_000 });
    await expect(customer.getByRole("heading", { level: 1, name: "מיזוג אוויר ברעננה" })).toBeVisible();
    await expect(customer.getByRole("list", { name: "בעלי מקצוע" }).getByRole("article").first()).toBeVisible();
    await expectFitsWidth(customer);
  });

  await test.step("open the business page", async () => {
    await customer.getByRole("link", { name: business.name }).click();
    await expect(customer).toHaveURL(new RegExp(`/p/${business.slug}$`));
    await expect(customer.getByRole("heading", { level: 1, name: business.name })).toBeVisible();
    await expect(customer.getByRole("region", { name: "ביקורות" })).toBeVisible();
    await expectFitsWidth(customer);
  });

  await test.step("fill the contact form signed out, one step at a time", async () => {
    await customer.getByRole("link", { name: "שליחת פנייה" }).click();
    await expect(customer).toHaveURL(new RegExp(`/p/${business.slug}/contact$`));
    await customer.getByRole("textbox", { name: "מה צריך לעשות?" }).fill(description);
    await customer.getByRole("button", { name: "המשך" }).click();
    // A tap on an answer moves on by itself: the city, then "when?".
    await customer.getByRole("group", { name: "עיר" }).getByRole("button", { name: "רעננה" }).click();
    await expectFitsWidth(customer);
    await customer.getByRole("group", { name: "מתי?" }).getByRole("button", { name: /^גמיש/ }).click();
    await expect(customer.getByRole("heading", { level: 2, name: "בדיקה ושליחה" })).toBeVisible();
    await customer.getByRole("button", { name: "התחברות ושליחה" }).click();
  });

  await test.step("sign in by phone (the code from the API log) and come back to the form", async () => {
    await expect(customer).toHaveURL(/\/login\?returnTo=/);
    await signInWithPhone(customer, phoneFor(testInfo, 1), firstName);
    await expect(customer).toHaveURL(new RegExp(`/p/${business.slug}/contact$`));
    // What was typed before the sign-in is kept, and the form opens on its last step.
    await expect(customer.getByText(description)).toBeVisible();
  });

  await test.step("send the inquiry and land in its chat", async () => {
    await customer.getByRole("button", { name: "שליחת הפנייה" }).click();
    await expect(customer).toHaveURL(/\/me\/inquiries\/[0-9a-f-]+$/);
    await expect(customer.getByRole("heading", { level: 1, name: business.name })).toBeVisible();
    const messages = customer.getByRole("list", { name: "ההודעות בפנייה" });
    await expect(messages).toContainText(description);
    await customer.getByRole("textbox", { name: "הודעה לעסק" }).fill(followUp);
    await customer.getByRole("button", { name: "שליחה" }).click();
    await expect(messages).toContainText(followUp);
    await expectFitsWidth(customer);
  });

  const pro = await person();
  await test.step("the professional opens the inquiry in the console and replies", async () => {
    await signInAsDemo(pro, adminUrl, demoPro);
    await pro.goto(`${adminUrl}/o/${business.slug}/inquiries`);
    // Each row shows the customer's name and the last message.
    await pro.getByRole("list", { name: "פניות" }).getByRole("link", { name: followUp }).click();
    await expect(pro.getByRole("heading", { level: 1, name: firstName })).toBeVisible();
    const conversation = pro.getByRole("list", { name: "ההודעות בפנייה" });
    await expect(conversation).toContainText(description);
    await expect(conversation).toContainText(followUp);
    // The customer's details are there to call back.
    await expect(pro.getByRole("region", { name: "פרטי הלקוח" })).toContainText(firstName);
    await pro.getByRole("textbox", { name: "תשובה ללקוח" }).fill(reply);
    await pro.getByRole("button", { name: "שליחה" }).click();
    await expect(conversation).toContainText(reply);
    await expectFitsWidth(pro);
  });

  await test.step("the professional marks the job won", async () => {
    const status = pro.getByRole("combobox", { name: "מה המצב של הפנייה?" });
    await chooseOption(status, "העבודה בוצעה");
    await expect(status).toHaveText(/העבודה בוצעה/);
    // Saved: still won after a reload.
    await expect(async () => {
      await pro.reload();
      await expect(status).toHaveText(/העבודה בוצעה/, { timeout: 5_000 });
    }).toPass({ timeout: 30_000 });
  });

  await test.step("the customer sees the reply in the chat and the inquiry in their list", async () => {
    await customer.reload();
    await expect(customer.getByRole("list", { name: "ההודעות בפנייה" })).toContainText(reply);
    await customer.getByRole("link", { name: "הפניות שלי" }).click();
    await expect(customer).toHaveURL(/\/me\/inquiries$/);
    await expect(customer.getByRole("main")).toContainText(business.name);
    await expectFitsWidth(customer);
  });
});
