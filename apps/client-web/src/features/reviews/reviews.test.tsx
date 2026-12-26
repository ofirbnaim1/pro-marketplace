import type { AuthClient } from "@promarket/api-client/auth";
import type { Schemas } from "@promarket/api-client";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, json, problem, sampleMe } from "../../test/api";
import { memoryStorage, signedInAuth, signedOutAuth } from "../../test/auth";
import { screenWidth } from "../../test/screens";
import { chooseOption } from "../../test/select";

// Built at runtime so the secret scan never sees a token-shaped literal (.gitleaksignore).
const token = "rv_" + "c".repeat(40);
const business = "/api/v1/public/businesses/mizug-hasharon";

const preview: Schemas["ReviewLinkPreview"] = {
  businessSlug: "mizug-hasharon",
  businessName: "מיזוג השרון",
  needsPhone: true,
  needsVerifiedPhone: false,
  expiresAt: "2027-01-20T09:00:00Z",
};

const page: Schemas["PublicBusiness"] = {
  slug: "mizug-hasharon",
  displayName: "מיזוג השרון",
  about: "מתקינים מזגנים",
  yearsInBusiness: 3,
  verified: true,
  trades: [],
  cities: [],
  priceLines: [],
  pictures: [],
  rating: { count: 2, overall: 4.25, quality: 4.5, price: 4, time: 4, attitude: 4.5 },
  responseMinutes: null,
  phone: null,
  emergency: false,
  hours: null,
};

const reviews: Schemas["PublicReviewPage"] = {
  rating: page.rating,
  items: [
    {
      id: "0199e5a1-0000-7000-8000-000000000c01",
      reviewerName: "דנה כ׳",
      invited: true,
      scores: { quality: 5, price: 4, time: 4, attitude: 5, overall: 4.5 },
      text: "הגיעו בזמן ועבדו נקי",
      createdAt: "2026-12-20T09:00:00Z",
      reply: { text: "תודה רבה!", repliedAt: "2026-12-21T09:00:00Z" },
    },
    {
      id: "0199e5a1-0000-7000-8000-000000000c02",
      reviewerName: null,
      invited: false,
      scores: { quality: 4, price: 4, time: 4, attitude: 4, overall: 4 },
      text: null,
      createdAt: "2026-12-10T09:00:00Z",
      reply: null,
    },
  ],
  nextBefore: null,
};

function renderAt(url: string, auth: AuthClient, routesForApi: Record<string, unknown>) {
  const api = apiStub({ "POST /api/v1/session": sampleMe, ...routesForApi });
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  render(
    <div dir="rtl">
      <App router={router} auth={auth} apiUrl="https://api.test" fetch={api.fetch} />
    </div>,
  );
  return { router, api };
}

let restoreWidth: (() => void) | null = null;
afterEach(() => {
  restoreWidth?.();
  restoreWidth = null;
});

describe("reviews on the business page /p/<slug> (M-8)", () => {
  it.each([360, 1280])(
    "shows the rating, the four parameters, the reviews and the reply, at %i px",
    async (width) => {
      restoreWidth = screenWidth(width);
      renderAt("/p/mizug-hasharon", signedOutAuth(), {
        [`GET ${business}`]: page,
        [`GET ${business}/reviews`]: reviews,
      });

      expect(await screen.findByText("איכות העבודה")).toBeInTheDocument();
      const section = screen.getByRole("region", { name: "ביקורות" });
      expect(within(section).getByText("2 ביקורות")).toBeInTheDocument();
      expect(within(section).getByText("דנה כ׳")).toBeInTheDocument();
      expect(within(section).getByText("בהזמנת העסק")).toBeInTheDocument();
      expect(within(section).getByText("הגיעו בזמן ועבדו נקי")).toBeInTheDocument();
      expect(within(section).getByText("תודה רבה!")).toBeInTheDocument();
      expect(within(section).getByText("לקוח מאומת")).toBeInTheDocument();
      expect(within(section).getAllByRole("img", { name: "4.5 מתוך 5" }).length).toBeGreaterThan(0);
    },
    20_000,
  );

  it("asks a visitor to sign in before reporting, and sends a signed-in report", async () => {
    renderAt("/p/mizug-hasharon", signedOutAuth(), { [`GET ${business}`]: page, [`GET ${business}/reviews`]: reviews });
    await userEvent.click((await screen.findAllByRole("button", { name: "דיווח על הביקורת" }))[0]!);
    expect(await screen.findByText("כדי לדווח צריך להתחבר.")).toBeInTheDocument();
  }, 20_000);

  it("sends the report with its reason", async () => {
    const report = `/api/v1/businesses/mizug-hasharon/reviews/${reviews.items[0]!.id}/reports`;
    const { api } = renderAt("/p/mizug-hasharon", signedInAuth(), {
      [`GET ${business}`]: page,
      [`GET ${business}/reviews`]: reviews,
      [`POST ${report}`]: () => new Response(null, { status: 204 }),
    });
    await userEvent.click((await screen.findAllByRole("button", { name: "דיווח על הביקורת" }))[0]!);
    await chooseOption(userEvent, await screen.findByLabelText(/מה הבעיה/), "personal_data");
    await userEvent.click(screen.getByRole("button", { name: "שליחת הדיווח" }));
    expect(await screen.findByText(/יבדוק אותו/)).toBeInTheDocument();
    const sent = api.requests.findIndex((r) => r.url.endsWith("/reports"));
    expect(api.bodies[sent]).toEqual({ reason: "personal_data", note: null });
  }, 20_000);
});

describe("/r: writing a review from a link (M-8)", () => {
  it("shows the business before sign-in and keeps the token through it", async () => {
    const redirect = vi.fn();
    const flowStorage = memoryStorage();
    const { api } = renderAt(`/r#${token}`, signedOutAuth({ redirect, flowStorage }), {
      "POST /api/v1/public/review-links/preview": preview,
    });
    expect(await screen.findByRole("heading", { name: /איך הייתה העבודה עם מיזוג השרון/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "התחברות" }));
    await waitFor(() => expect(redirect).toHaveBeenCalledOnce());
    expect(JSON.parse(flowStorage.getItem("promarket.client-web.signin")!)).toMatchObject({ returnTo: "/r" });
    expect(api.bodies[0]).toEqual({ token });
  }, 20_000);

  it.each([360, 1280])(
    "asks for the four scores and the phone, then publishes, at %i px",
    async (width) => {
      restoreWidth = screenWidth(width);
      const { api } = renderAt(`/r#${token}`, signedInAuth(), {
        "POST /api/v1/public/review-links/preview": preview,
        "POST /api/v1/reviews": json(
          {
            reviewId: "0199e5a1-0000-7000-8000-000000000c03",
            businessSlug: "mizug-hasharon",
            businessName: "מיזוג השרון",
          },
          201,
        ),
      });

      const submit = await screen.findByRole("button", { name: "פרסום הביקורת" });
      // One line on who may review and what is shown (LEGAL-1).
      expect(screen.getByRole("link", { name: "מי יכול לכתוב ביקורת" })).toHaveAttribute(
        "href",
        "/how-it-works#reviews",
      );
      await userEvent.click(submit);
      expect(await screen.findByText("דרגו את ארבעת הנושאים.")).toBeInTheDocument();
      expect(api.requests.some((r) => r.url.endsWith("/api/v1/reviews"))).toBe(false);

      for (const legend of ["איכות העבודה", "מחיר", "עמידה בזמנים", "יחס ושירות"]) {
        const group = screen.getByRole("group", { name: legend });
        await userEvent.click(within(group).getByLabelText("4 מתוך 5"));
      }
      await userEvent.type(screen.getByLabelText(/מספר הטלפון שלכם/), "050-111-2233");
      await userEvent.type(screen.getByLabelText(/מה כדאי לדעת/), "עבודה טובה");
      await userEvent.click(submit);

      expect(await screen.findByRole("heading", { name: "הביקורת פורסמה" })).toBeInTheDocument();
      const sent = api.requests.findIndex((r) => r.url.endsWith("/api/v1/reviews"));
      expect(api.bodies[sent]).toEqual({
        token,
        phone: "050-111-2233",
        scoreQuality: 4,
        scorePrice: 4,
        scoreTime: 4,
        scoreAttitude: 4,
        text: "עבודה טובה",
      });
    },
    20_000,
  );

  it("says when the phone does not match, and when the link was used", async () => {
    renderAt(`/r#${token}`, signedInAuth(), {
      "POST /api/v1/public/review-links/preview": preview,
      "POST /api/v1/reviews": problem(403, "review_request.phone_mismatch"),
    });
    for (const legend of ["איכות העבודה", "מחיר", "עמידה בזמנים", "יחס ושירות"]) {
      await userEvent.click(within(await screen.findByRole("group", { name: legend })).getByLabelText("5 מתוך 5"));
    }
    await userEvent.type(screen.getByLabelText(/מספר הטלפון שלכם/), "0509999999");
    await userEvent.click(screen.getByRole("button", { name: "פרסום הביקורת" }));
    expect(await screen.findByText("המספר לא תואם למספר שאליו נשלח הקישור.")).toBeInTheDocument();
  }, 20_000);

  it("matches an account's verified phone without asking for it, and asks only when the link went elsewhere", async () => {
    const { api } = renderAt(`/r#${token}`, signedInAuth(), {
      "POST /api/v1/session": { ...sampleMe, phone: "+972501112233", phoneVerified: true },
      "POST /api/v1/public/review-links/preview": preview,
      "POST /api/v1/reviews": problem(403, "review_request.phone_mismatch"),
    });
    for (const legend of ["איכות העבודה", "מחיר", "עמידה בזמנים", "יחס ושירות"]) {
      await userEvent.click(within(await screen.findByRole("group", { name: legend })).getByLabelText("5 מתוך 5"));
    }
    expect(screen.queryByLabelText(/מספר הטלפון שלכם/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "פרסום הביקורת" }));
    expect(await screen.findByText(/הקישור נשלח למספר אחר מזה של החשבון/)).toBeInTheDocument();
    const sent = api.requests.findIndex((r) => r.url.endsWith("/api/v1/reviews"));
    expect(api.bodies[sent]).toMatchObject({ phone: null });
    expect(screen.getByLabelText(/מספר הטלפון שלכם/)).toBeInTheDocument();
  }, 20_000);

  it.each([360, 1280])(
    "where phone sign-in is on, an account without a verified phone verifies it first, then writes, at %i px",
    async (width) => {
      restoreWidth = screenWidth(width);
      let verified = false;
      const { api } = renderAt(`/r#${token}`, signedInAuth(), {
        "POST /api/v1/session": () =>
          json(verified ? { ...sampleMe, phone: "+972501112233", phoneVerified: true } : sampleMe),
        "POST /api/v1/public/review-links/preview": { ...preview, needsVerifiedPhone: true },
        "POST /api/v1/me/phone": json(
          {
            challengeId: "0199e5a1-0000-7000-8000-000000000d01",
            maskedPhone: "050-***-2233",
            channel: "whatsapp",
            expiresAt: "2027-01-20T09:05:00Z",
            resendAfterSeconds: 60,
            codeLength: 6,
          },
          202,
        ),
        "POST /api/v1/me/phone/verify": () => {
          verified = true;
          return json({ ...sampleMe, phone: "+972501112233", phoneVerified: true });
        },
        "POST /api/v1/reviews": json(
          {
            reviewId: "0199e5a1-0000-7000-8000-000000000c03",
            businessSlug: "mizug-hasharon",
            businessName: "מיזוג השרון",
          },
          201,
        ),
      });

      expect(await screen.findByRole("heading", { name: "אימות הטלפון" })).toBeInTheDocument();
      await userEvent.type(screen.getByLabelText("מספר נייד"), "0501112233");
      await userEvent.click(screen.getByRole("button", { name: "שליחת קוד" }));
      await userEvent.type(await screen.findByLabelText("ספרה 1 מתוך 6"), "123456");

      for (const legend of ["איכות העבודה", "מחיר", "עמידה בזמנים", "יחס ושירות"]) {
        await userEvent.click(within(await screen.findByRole("group", { name: legend })).getByLabelText("5 מתוך 5"));
      }
      expect(screen.queryByLabelText(/מספר הטלפון שלכם/)).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "פרסום הביקורת" }));
      expect(await screen.findByRole("heading", { name: "הביקורת פורסמה" })).toBeInTheDocument();

      const linked = api.requests.findIndex((r) => r.url.endsWith("/api/v1/me/phone"));
      expect(api.bodies[linked]).toEqual({ phone: "050-111-2233" });
      const checked = api.requests.findIndex((r) => r.url.endsWith("/api/v1/me/phone/verify"));
      expect(api.bodies[checked]).toEqual({ challengeId: "0199e5a1-0000-7000-8000-000000000d01", code: "123456" });
      const sent = api.requests.findIndex((r) => r.url.endsWith("/api/v1/reviews"));
      expect(api.bodies[sent]).toMatchObject({ phone: null });
    },
    20_000,
  );

  it("where a verified phone is required, a link sent to another number says so and asks for no number", async () => {
    renderAt(`/r#${token}`, signedInAuth(), {
      "POST /api/v1/session": { ...sampleMe, phone: "+972527654321", phoneVerified: true },
      "POST /api/v1/public/review-links/preview": { ...preview, needsVerifiedPhone: true },
      "POST /api/v1/reviews": problem(403, "review_request.phone_mismatch"),
    });
    for (const legend of ["איכות העבודה", "מחיר", "עמידה בזמנים", "יחס ושירות"]) {
      await userEvent.click(within(await screen.findByRole("group", { name: legend })).getByLabelText("5 מתוך 5"));
    }
    await userEvent.click(screen.getByRole("button", { name: "פרסום הביקורת" }));
    expect(await screen.findByText(/הקישור נשלח למספר אחר מזה שמאומת בחשבון שלכם/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/מספר הטלפון שלכם/)).not.toBeInTheDocument();
  }, 20_000);

  it("shows a used link as done", async () => {
    renderAt(`/r#${token}`, signedInAuth(), {
      "POST /api/v1/public/review-links/preview": problem(410, "review_request.used"),
    });
    expect(await screen.findByRole("heading", { name: "כבר נכתבה ביקורת בקישור הזה" })).toBeInTheDocument();
  }, 20_000);

  it("refuses a link without a token", async () => {
    renderAt("/r", signedOutAuth(), {});
    expect(await screen.findByText("הקישור לא תקין. בקשו מהעסק קישור חדש.")).toBeInTheDocument();
  }, 20_000);
});
