import { chooseOption } from "../../test/select";
import type { Schemas } from "@promarket/api-client";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, json, sampleMe } from "../../test/api";
import { signedInAuth, signedInOperatorAuth } from "../../test/auth";
import { screenWidth } from "../../test/screens";

// Task TRUST-1: complaints about a job (business and operator sides) and licences (owner and operator sides).
const studio = sampleMe.memberships[0]!;
const org = `/api/v1/organizations/${studio.organization.id}`;
const owner = {
  ...sampleMe,
  memberships: [
    {
      ...studio,
      permissions: [...studio.permissions, "marketplace.page.edit", "inquiries.manage"],
    },
  ],
};
const trade = { id: "00000000-0000-7000-8000-00000000c003", slug: "chashmal", name: "חשמל", licensed: true };

const complaint: Schemas["Complaint"] = {
  id: "0199e5a1-0000-7000-8000-00000000c0c1",
  inquiryId: "0199e5a1-0000-7000-8000-00000000a001",
  category: "price_changed",
  description: "סוכם על 350 והטכנאי דרש 600",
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
  business: { slug: "neshima", displayName: "נשימה" },
  customerName: "דנה כהן",
  organizationId: studio.organization.id,
  businessOpenCount: 1,
  businessTotalCount: 3,
};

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

describe("the business's complaints (TRUST-1)", () => {
  it.each([360, 1280])("lists a report and answers it once, at %i px", async (width) => {
    let answered = false;
    const { api } = renderAt(
      "/o/neshima/complaints",
      {
        [`GET ${org}/complaints`]: () =>
          json({
            items: [answered ? { ...complaint, businessAnswer: "נחזיר את ההפרש" } : complaint],
            openCount: 1,
          }),
        [`POST ${org}/complaints/${complaint.id}/answer`]: () => {
          answered = true;
          return json({ ...complaint, businessAnswer: "נחזיר את ההפרש" });
        },
      },
      width,
    );
    const card = await screen.findByRole("article");
    expect(within(card).getByText("מחיר שונה מהמוסכם")).toBeInTheDocument();
    expect(within(card).getByText("סוכם על 350 והטכנאי דרש 600")).toBeInTheDocument();
    const send = within(card).getByRole("button", { name: "שליחת התגובה" });
    expect(send).toBeDisabled();
    await userEvent.type(within(card).getByLabelText(/התגובה שלכם/), "נחזיר את ההפרש");
    await userEvent.click(send);
    await waitFor(() => expect(api.bodies).toContainEqual({ answer: "נחזיר את ההפרש" }));
    expect(await within(card).findByText("נחזיר את ההפרש")).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "שליחת התגובה" })).not.toBeInTheDocument();
  });

  it("gives an admin the report to read but no answer box", async () => {
    const admin = { ...owner, memberships: [{ ...studio, permissions: [...studio.permissions, "inquiries.manage"] }] };
    renderAt("/o/neshima/complaints", {
      "POST /api/v1/session": admin,
      [`GET ${org}/complaints`]: { items: [complaint], openCount: 1 },
    });
    const card = await screen.findByRole("article");
    expect(within(card).getByText(/רק בעלים של העסק יכולים להגיב/)).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "שליחת התגובה" })).not.toBeInTheDocument();
  });
});

describe("the operator's complaints queue (TRUST-1)", () => {
  it.each([360, 1280])("closes a report with an outcome and a note, at %i px", async (width) => {
    const { api } = renderAt(
      "/operator/complaints",
      {
        "GET /api/v1/platform/marketplace/complaints": { items: [complaint], openCount: 1 },
        [`POST /api/v1/platform/marketplace/complaints/${complaint.id}/decision`]: json({
          ...complaint,
          status: "closed",
          outcome: "warning",
          outcomeNote: "ביקשנו מהעסק לתאם",
        }),
      },
      width,
    );
    expect(await screen.findByText(/1 פתוחים · 3 בסך הכול לעסק/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "פתיחה והחלטה" }));
    const dialog = await screen.findByRole("dialog");
    const close = within(dialog).getByRole("button", { name: "סגירת הדיווח" });
    expect(close).toBeDisabled();
    await chooseOption(userEvent, within(dialog).getByRole("combobox", { name: /תוצאה/ }), "warning");
    await userEvent.type(within(dialog).getByLabelText(/הסבר קצר/), "ביקשנו מהעסק לתאם");
    await userEvent.click(close);
    await waitFor(() => expect(api.bodies).toContainEqual({ outcome: "warning", note: "ביקשנו מהעסק לתאם" }));
  });
});

describe("licences (TRUST-1)", () => {
  it("shows the owner a card per licensed trade and sends a licence for checking", async () => {
    const { api } = renderAt("/o/neshima/verification", {
      [`GET ${org}/business/verification`]: {
        status: "pending",
        submittedAt: null,
        note: null,
        registrationNumberMasked: null,
        licenceNumberMasked: null,
        licenceRequired: true,
      },
      [`GET ${org}/business/licences`]: {
        items: [{ trade, licenceLabel: "רישיון חשמלאי", licence: null }],
        requiredForListing: true,
      },
      [`POST ${org}/business/licences`]: json({ trade, licenceLabel: "רישיון חשמלאי", licence: null }),
    });
    const card = await screen.findByRole("region", { name: "רישיון · חשמל" });
    expect(within(card).getByText(/בלי רישיון מאושר העסק לא יופיע בחיפוש/)).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "שליחה לבדיקה" })).toBeDisabled();
    await userEvent.type(within(card).getByLabelText(/מספר רישיון/), "40123");
    await userEvent.type(within(card).getByLabelText(/שם בעל הרישיון/), "דנה כהן");
    await userEvent.type(within(card).getByLabelText(/תוקף עד/), "30/09/2027");
    await userEvent.click(within(card).getByRole("button", { name: "שליחה לבדיקה" }));
    await waitFor(() =>
      expect(api.bodies).toContainEqual(
        expect.objectContaining({
          tradeId: trade.id,
          licenceType: "רישיון חשמלאי",
          number: "40123",
          holderName: "דנה כהן",
        }),
      ),
    );
  });
});
