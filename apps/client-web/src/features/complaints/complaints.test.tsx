import type { Schemas } from "@promarket/api-client";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, json, problem, signedInRoutes } from "../../test/api";
import { signedInAuth } from "../../test/auth";
import { screenWidth } from "../../test/screens";

const id = "0199e5a1-0000-7000-8000-00000000a001";
const trade = { id: "00000000-0000-7000-8000-00000000c001", slug: "mizug-avir", name: "מיזוג אוויר", licensed: false };
const raanana = { id: "00000000-0000-7000-8000-00000000d001", slug: "raanana", name: "רעננה", area: "sharon" };

const inquiry: Schemas["Inquiry"] = {
  id,
  status: "contacted",
  urgency: "today",
  preferredTime: null,
  neighbourhood: null,
  trade,
  city: raanana,
  description: "המזגן בסלון מטפטף מים",
  createdAt: "2026-12-24T08:00:00Z",
  firstReplyAt: null,
  otherSideReadAt: null,
  messages: [],
  business: { slug: "mizug-hasharon", displayName: "מיזוג השרון" },
  customer: null,
  reviewAvailable: false,
  maxPhotosPerMessage: 5,
};

const complaint: Schemas["Complaint"] = {
  id: "0199e5a1-0000-7000-8000-00000000c0c1",
  inquiryId: id,
  category: "no_show",
  description: "הטכנאי קבע ולא הגיע",
  status: "open",
  photos: [],
  businessAnswer: null,
  businessAnsweredAt: null,
  businessDueAt: "2026-12-29T21:59:59Z",
  decisionDueAt: "2027-01-04T21:59:59Z",
  outcome: null,
  outcomeNote: null,
  closedAt: null,
  createdAt: "2026-12-25T08:00:00Z",
  trade,
  business: { slug: "mizug-hasharon", displayName: "מיזוג השרון" },
  customerName: null,
  organizationId: "0199e5a1-0000-7000-8000-000000000003",
  businessOpenCount: null,
  businessTotalCount: null,
};

let restore: (() => void) | null = null;
afterEach(() => {
  vi.unstubAllGlobals();
  restore?.();
  restore = null;
});

function renderAt(url: string, api: Record<string, unknown>, width = 360) {
  restore = screenWidth(width);
  const stub = apiStub({ ...signedInRoutes, ...api });
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  render(
    <div dir="rtl">
      <App router={router} auth={signedInAuth()} apiUrl="https://api.test" fetch={stub.fetch} />
    </div>,
  );
  return { stub, router };
}

describe("reporting a problem with a job (TRUST-1)", () => {
  it.each([360, 1280])("validates, sends the report and returns to the chat, at %i px", async (width) => {
    const { stub, router } = renderAt(
      `/me/inquiries/${id}/report`,
      {
        [`GET /api/v1/me/inquiries/${id}`]: inquiry,
        "GET /api/v1/me/complaints": { items: [], openCount: 0 },
        [`POST /api/v1/me/inquiries/${id}/complaints`]: json(complaint, 201),
      },
      width,
    );
    expect(await screen.findByRole("heading", { level: 1, name: /מה קרה עם/ })).toBeInTheDocument();
    expect(screen.getByText(/3 ימי עסקים/)).toBeInTheDocument();
    expect(screen.getByText(/7 ימי עסקים/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "שליחת הדיווח" }));
    expect(await screen.findByText("בחרו מה הייתה הבעיה.")).toBeInTheDocument();
    expect(screen.getByText(/לפחות 10 תווים/)).toBeInTheDocument();
    expect(stub.requests.some((r) => r.method === "POST" && r.url.includes("/complaints"))).toBe(false);

    await userEvent.click(screen.getByRole("radio", { name: "לא הגיע" }));
    await userEvent.type(screen.getByRole("textbox"), "הטכנאי קבע ולא הגיע");
    await userEvent.click(screen.getByRole("button", { name: "שליחת הדיווח" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/me/inquiries/${id}`));
    expect(stub.bodies).toContainEqual({ category: "no_show", description: "הטכנאי קבע ולא הגיע", mediaIds: [] });
  });

  it("shows the API's refusal in words", async () => {
    renderAt(`/me/inquiries/${id}/report`, {
      [`GET /api/v1/me/inquiries/${id}`]: inquiry,
      "GET /api/v1/me/complaints": { items: [], openCount: 0 },
      [`POST /api/v1/me/inquiries/${id}/complaints`]: problem(429, "complaint.rate_limited"),
    });
    await screen.findByRole("heading", { level: 1, name: /מה קרה עם/ });
    await userEvent.click(screen.getByRole("radio", { name: "אחר" }));
    await userEvent.type(screen.getByRole("textbox"), "תיאור מספיק ארוך");
    await userEvent.click(screen.getByRole("button", { name: "שליחת הדיווח" }));
    expect(await screen.findByText(/מספר הדיווחים המרבי/)).toBeInTheDocument();
  });

  it("points an open report to its status instead of a second form", async () => {
    renderAt(`/me/inquiries/${id}/report`, {
      [`GET /api/v1/me/inquiries/${id}`]: inquiry,
      "GET /api/v1/me/complaints": { items: [complaint], openCount: 1 },
    });
    expect(await screen.findByText(/כבר יש דיווח פתוח/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "שליחת הדיווח" })).not.toBeInTheDocument();
  });

  it("shows the report, the business's answer and the outcome under the chat", async () => {
    const closed: Schemas["Complaint"] = {
      ...complaint,
      status: "closed",
      businessAnswer: "נתאם מחדש",
      businessAnsweredAt: "2026-12-26T08:00:00Z",
      outcome: "warning",
      outcomeNote: "ביקשנו מהעסק לתאם מחדש",
      closedAt: "2026-12-27T08:00:00Z",
    };
    renderAt(`/me/inquiries/${id}`, {
      [`GET /api/v1/me/inquiries/${id}`]: inquiry,
      [`POST /api/v1/me/inquiries/${id}/read`]: new Response(null, { status: 204 }),
      "GET /api/v1/me/complaints": { items: [closed], openCount: 0 },
    });
    const region = await screen.findByRole("region", { name: "דיווח על בעיה" });
    expect(within(region).getByText("הטיפול הסתיים")).toBeInTheDocument();
    expect(within(region).getByText("נתאם מחדש")).toBeInTheDocument();
    expect(within(region).getByText("העסק קיבל אזהרה")).toBeInTheDocument();
    expect(within(region).getByText("ביקשנו מהעסק לתאם מחדש")).toBeInTheDocument();
  });
});
