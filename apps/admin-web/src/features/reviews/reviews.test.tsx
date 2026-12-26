import type { Schemas } from "@promarket/api-client";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, json, problem, sampleMe } from "../../test/api";
import { signedInAuth, signedInOperatorAuth } from "../../test/auth";
import { screenWidth } from "../../test/screens";
import { requestMessage, whatsAppNumber } from "./ReviewRequests";
import { chooseOption } from "../../test/select";

const studio = sampleMe.memberships[0]!;
const base = `/api/v1/organizations/${studio.organization.id}/business`;
const owner = {
  ...sampleMe,
  memberships: [
    { ...studio, permissions: [...studio.permissions, "marketplace.page.edit", "marketplace.reviews.reply"] },
  ],
};

const review: Schemas["BusinessReview"] = {
  id: "0199e5a1-0000-7000-8000-000000000c01",
  reviewerName: "יוסי ל׳",
  source: "review_request",
  scores: { quality: 5, price: 4, time: 5, attitude: 4, overall: 4.5 },
  text: "עבודה מצוינת",
  status: "published",
  createdAt: "2026-12-20T09:00:00Z",
  reply: null,
  openReports: 0,
  reportedByBusiness: false,
};

const reviewPage: Schemas["BusinessReviewPage"] = {
  rating: { count: 1, overall: 4.5, quality: 5, price: 4, time: 5, attitude: 4 },
  items: [review],
  nextBefore: null,
};

const requestPage: Schemas["ReviewRequestPage"] = { items: [], nextBefore: null, sentInWindow: 0, windowLimit: 20 };

let restore: (() => void) | undefined;
afterEach(() => restore?.());

function renderAt(url: string, routesForApi: Record<string, unknown>, width = 1280) {
  restore = screenWidth(width);
  const api = apiStub({ "POST /api/v1/session": owner, ...routesForApi });
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  render(
    <App
      router={router}
      auth={signedInAuth()}
      operatorAuth={signedInOperatorAuth()}
      apiUrl="https://api.test"
      fetch={api.fetch}
    />,
  );
  return { api, router };
}

describe("the business's reviews (M-8)", () => {
  it.each([360, 1280])(
    "lists the reviews with the rating and replies once, at %i px",
    async (width) => {
      let replied = false;
      const { api } = renderAt(
        "/o/neshima/reviews",
        {
          [`GET ${base}/reviews`]: () =>
            json(
              replied
                ? { ...reviewPage, items: [{ ...review, reply: { text: "תודה!", repliedAt: "2026-12-21T09:00:00Z" } }] }
                : reviewPage,
            ),
          [`POST ${base}/reviews/${review.id}/reply`]: () => {
            replied = true;
            return json({ ...review, reply: { text: "תודה!", repliedAt: "2026-12-21T09:00:00Z" } });
          },
        },
        width,
      );

      const card = await screen.findByRole("article", { name: "ביקורת של יוסי ל׳" });
      expect(within(card).getByText("עבודה מצוינת")).toBeInTheDocument();
      expect(within(card).getByText("מפורסמת")).toBeInTheDocument();
      expect(screen.getByRole("region", { name: "הדירוג של העסק" })).toHaveTextContent("איכות העבודה");

      await userEvent.click(within(card).getByRole("button", { name: "תגובה" }));
      await userEvent.type(within(card).getByLabelText(/התגובה שלכם/), "תודה!");
      await userEvent.click(within(card).getByRole("button", { name: "פרסום התגובה" }));
      expect(await within(card).findByText("תודה!")).toBeInTheDocument();
      expect(within(card).queryByRole("button", { name: "תגובה" })).not.toBeInTheDocument();
      const sent = api.requests.findIndex((r) => r.url.endsWith("/reply"));
      expect(api.bodies[sent]).toEqual({ text: "תודה!" });
    },
    20_000,
  );

  it("reports a review with a reason", async () => {
    const { api } = renderAt("/o/neshima/reviews", {
      [`GET ${base}/reviews`]: reviewPage,
      [`POST ${base}/reviews/${review.id}/reports`]: { ...review, reportedByBusiness: true, openReports: 1 },
    });
    await userEvent.click(await screen.findByRole("button", { name: "דיווח" }));
    await chooseOption(userEvent, await screen.findByLabelText(/סיבת הדיווח/), "not_a_customer");
    await userEvent.click(screen.getByRole("button", { name: "שליחת הדיווח" }));
    await waitFor(() => expect(api.requests.some((r) => r.url.endsWith("/reports"))).toBe(true));
    const sent = api.requests.findIndex((r) => r.url.endsWith("/reports"));
    expect(api.bodies[sent]).toEqual({ reason: "not_a_customer", note: null });
  }, 20_000);

  it.each([360, 1280])(
    "makes a review link and offers WhatsApp, SMS and copy, at %i px",
    async (width) => {
      const link = "http://localhost:5174/r#" + "t".repeat(43);
      const { api } = renderAt(
        "/o/neshima/reviews",
        {
          [`GET ${base}/reviews`]: reviewPage,
          [`GET ${base}/review-requests`]: requestPage,
          [`POST ${base}/review-requests`]: json(
            {
              request: {
                id: "0199e5a1-0000-7000-8000-000000000d01",
                source: "review_request",
                customerName: "רון",
                phoneLast4: "2233",
                sentAt: "2026-12-24T09:00:00Z",
                expiresAt: "2027-01-23T09:00:00Z",
                usedAt: null,
              },
              link,
            },
            201,
          ),
        },
        width,
      );
      await userEvent.click(await screen.findByRole("button", { name: "בקשות ביקורת" }));
      expect(await screen.findByText("0 מתוך 20 ב־30 הימים האחרונים")).toBeInTheDocument();
      await userEvent.type(screen.getByLabelText(/הטלפון של הלקוח/), "050-111-2233");
      await userEvent.type(screen.getByLabelText(/שם הלקוח/), "רון");
      await userEvent.click(screen.getByRole("button", { name: "יצירת קישור" }));

      const dialog = await screen.findByRole("dialog", { name: "הקישור מוכן" });
      const whatsApp = within(dialog).getByRole("link", { name: /WhatsApp/ });
      expect(whatsApp.getAttribute("href")).toContain("https://wa.me/972501112233?text=");
      expect(decodeURIComponent(whatsApp.getAttribute("href")!)).toContain(link);
      expect(within(dialog).getByRole("link", { name: /SMS/ }).getAttribute("href")).toMatch(/^sms:\+972501112233/);
      expect(within(dialog).getByDisplayValue(link)).toBeInTheDocument();
      const sent = api.requests.findIndex((r) => r.method === "POST" && r.url.endsWith("/review-requests"));
      expect(api.bodies[sent]).toEqual({ phone: "050-111-2233", customerName: "רון" });
    },
    20_000,
  );

  it("explains a refused request", async () => {
    renderAt("/o/neshima/reviews", {
      [`GET ${base}/reviews`]: reviewPage,
      [`GET ${base}/review-requests`]: requestPage,
      [`POST ${base}/review-requests`]: problem(409, "review_request.recently_reviewed"),
    });
    await userEvent.click(await screen.findByRole("button", { name: "בקשות ביקורת" }));
    await userEvent.type(await screen.findByLabelText(/הטלפון של הלקוח/), "0501112233");
    await userEvent.click(screen.getByRole("button", { name: "יצירת קישור" }));
    expect(await screen.findByText("הלקוח הזה כתב ביקורת ב־90 הימים האחרונים.")).toBeInTheDocument();
  }, 20_000);

  it("builds the WhatsApp number and the message", () => {
    expect(whatsAppNumber("050-111-2233")).toBe("972501112233");
    expect(whatsAppNumber("+972 50 111 2233")).toBe("972501112233");
    expect(whatsAppNumber("12")).toBeNull();
    expect(requestMessage("מיזוג השרון", "רון", "https://x.test/r#a")).toBe(
      "שלום רון, תודה שבחרתם במיזוג השרון. נשמח אם תכתבו ביקורת קצרה, זה ייקח דקה: https://x.test/r#a",
    );
  }, 20_000);
});

describe("the business's verification (M-8)", () => {
  it.each([360, 1280])(
    "sends the numbers and shows the pending state, at %i px",
    async (width) => {
      const before: Schemas["BusinessVerification"] = {
        status: "pending",
        licenceRequired: true,
        registrationNumberMasked: null,
        licenceNumberMasked: null,
        submittedAt: null,
        decidedAt: null,
        note: null,
      };
      const { api } = renderAt(
        "/o/neshima/verification",
        {
          [`GET ${base}/verification`]: before,
          [`POST ${base}/verification`]: {
            ...before,
            registrationNumberMasked: "•••••",
            licenceNumberMasked: "•••••",
            submittedAt: "2026-12-24T09:00:00Z",
          },
        },
        width,
      );
      expect(await screen.findByText("עוד לא נשלחו פרטים. דף העסק יופיע בחיפוש רק אחרי האימות.")).toBeInTheDocument();
      await userEvent.type(screen.getByLabelText(/מספר עוסק/), "512345678");
      await userEvent.type(screen.getByLabelText(/מספר רישיון/), "40123");
      await userEvent.click(screen.getByRole("button", { name: "שליחה לאימות" }));
      expect(await screen.findByText(/צוות ProMarket בודק אותם/)).toBeInTheDocument();
      const sent = api.requests.findIndex((r) => r.method === "POST" && r.url.endsWith("/verification"));
      expect(api.bodies[sent]).toEqual({ registrationNumber: "512345678", licenceNumber: "40123" });
    },
    20_000,
  );

  it("shows the operator's reason when rejected", async () => {
    renderAt("/o/neshima/verification", {
      [`GET ${base}/verification`]: {
        status: "rejected",
        licenceRequired: false,
        registrationNumberMasked: "•••••",
        licenceNumberMasked: null,
        submittedAt: "2026-12-20T09:00:00Z",
        decidedAt: "2026-12-21T09:00:00Z",
        note: "המספר לא נמצא ברשם",
      },
    });
    expect(await screen.findByText("המספר לא נמצא ברשם")).toBeInTheDocument();
    expect(screen.getByText("לא אושר")).toBeInTheDocument();
  }, 20_000);
});

describe("the operator's queues (M-8)", () => {
  const item: Schemas["VerificationQueueItem"] = {
    organizationId: "0199e5a1-0000-7000-8000-000000000e01",
    slug: "chashmal-hasharon",
    displayName: "חשמל השרון",
    status: "pending",
    trades: [{ id: "00000000-0000-7000-8000-00000000c003", slug: "chashmal", name: "חשמל", licensed: true }],
    licenceRequired: true,
    hasLicence: true,
    submittedAt: "2026-12-23T09:00:00Z",
    decidedAt: null,
  };

  it.each([360, 1280])(
    "opens a case, shows the numbers and approves, at %i px",
    async (width) => {
      const { api } = renderAt(
        "/operator/verifications",
        {
          "GET /api/v1/platform/marketplace/verifications": { items: [item] },
          [`GET /api/v1/platform/marketplace/verifications/${item.organizationId}`]: {
            business: item,
            registrationNumber: "512345678",
            licenceNumber: "40123",
            note: null,
          },
          [`POST /api/v1/platform/marketplace/verifications/${item.organizationId}/decision`]: {
            ...item,
            status: "approved",
          },
        },
        width,
      );
      await userEvent.click(await screen.findByRole("button", { name: "פתיחה ובדיקה" }));
      const dialog = await screen.findByRole("dialog", { name: "חשמל השרון" });
      expect(await within(dialog).findByText("512345678")).toBeInTheDocument();
      expect(within(dialog).getByRole("button", { name: "דחייה" })).toBeDisabled();
      await userEvent.click(within(dialog).getByRole("button", { name: "אישור" }));
      await waitFor(() => expect(api.requests.some((r) => r.url.endsWith("/decision"))).toBe(true));
      const sent = api.requests.findIndex((r) => r.url.endsWith("/decision"));
      expect(api.bodies[sent]).toEqual({ decision: "approve", reason: null });
      expect(api.requests.some((r) => r.url.endsWith("/api/v1/session"))).toBe(false);
    },
    20_000,
  );

  it("decides a reported review", async () => {
    const moderation: Schemas["ModerationItem"] = {
      reviewId: "0199e5a1-0000-7000-8000-000000000c09",
      organizationId: item.organizationId,
      businessSlug: item.slug,
      businessName: item.displayName,
      reviewerName: "דנה כ׳",
      scores: { quality: 1, price: 1, time: 1, attitude: 1, overall: 1 },
      text: "גרוע",
      status: "held",
      createdAt: "2026-12-22T09:00:00Z",
      reply: null,
      reports: [
        {
          id: "0199e5a1-0000-7000-8000-000000000f01",
          reason: "personal_data",
          note: "יש שם טלפון",
          reportedBy: "business",
          createdAt: "2026-12-23T09:00:00Z",
        },
      ],
    };
    const { api } = renderAt("/operator/reviews", {
      "GET /api/v1/platform/marketplace/review-reports": { items: [moderation] },
      [`POST /api/v1/platform/marketplace/reviews/${moderation.reviewId}/decision`]: {
        ...moderation,
        status: "hidden_by_operator",
      },
    });
    await userEvent.click(await screen.findByRole("button", { name: "פתיחה והחלטה" }));
    const card = await screen.findByRole("dialog", { name: "חשמל השרון" });
    expect(within(card).getByText(/יש בה פרטים אישיים/)).toBeInTheDocument();
    await userEvent.click(within(card).getByRole("button", { name: "הסתרה" }));
    expect(api.requests.some((r) => r.url.endsWith("/decision"))).toBe(false);
    await userEvent.click(within(card).getByRole("button", { name: "כן, להסתיר" }));
    await waitFor(() => expect(api.requests.some((r) => r.url.endsWith("/decision"))).toBe(true));
    const sent = api.requests.findIndex((r) => r.url.endsWith("/decision"));
    expect(api.bodies[sent]).toEqual({ decision: "hide" });
  }, 20_000);

  it("lands on what waits, with a count for each queue", async () => {
    renderAt("/operator", {
      "GET /api/v1/platform/marketplace/verifications": { items: [item, { ...item, organizationId: "x2" }] },
      "GET /api/v1/platform/marketplace/review-reports": { items: [] },
      "GET /api/v1/platform/subscriptions": { items: [] },
    });
    expect(await screen.findByRole("heading", { level: 1, name: "מה מחכה לטיפול" })).toBeInTheDocument();
    expect(await screen.findByRole("region", { name: "אימות עסקים" })).toHaveTextContent("2");
    expect(screen.getByRole("region", { name: "דיווחים על ביקורות" })).toHaveTextContent("0");
  }, 20_000);

  it.each([360, 1280])(
    "offers sign-out on the operator's pages, at %i px",
    async (width) => {
      renderAt("/operator/reviews", { "GET /api/v1/platform/marketplace/review-reports": { items: [] } }, width);
      expect(await screen.findByRole("button", { name: "התנתקות" })).toBeInTheDocument();
    },
    20_000,
  );

  it("tells an operator-pool sign-in that is not a registered operator, and keeps them signed in", async () => {
    renderAt("/operator/reviews", {
      "GET /api/v1/platform/marketplace/review-reports": problem(403, "operator.not_registered"),
    });
    expect(await screen.findByText(/עדיין לא רשום כמפעיל/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "התנתקות" })).toBeInTheDocument();
  }, 20_000);
});
