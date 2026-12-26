import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, json, problem, sampleMe, sampleProfile, signedInRoutes } from "../../test/api";
import { signedInAuth } from "../../test/auth";

const consents = `POST /api/v1/organizations/${sampleMe.memberships[0]!.organization.id}/me/consents`;

function renderProfile(routesForApi: Record<string, unknown> = {}) {
  const api = apiStub({ ...signedInRoutes, ...routesForApi });
  render(
    <App
      router={createMemoryRouter(routes, { initialEntries: ["/me"] })}
      auth={signedInAuth()}
      apiUrl="https://api.test"
      fetch={api.fetch}
    />,
  );
  return api;
}

const recorded = (body: { purpose: string; channel: string; state: string }) =>
  json(
    {
      id: "0199e5a1-0000-7000-8000-000000000999",
      method: "self",
      textVersion: "draft-2026-10-15",
      occurredAt: "2026-10-15T09:00:00Z",
      ...body,
    },
    201,
  );

describe("notification consent", () => {
  it("shows the studio's recorded choices; marketing is off until chosen", async () => {
    renderProfile();
    expect(await screen.findByRole("switch", { name: "התראות בטלפון" })).toBeChecked();
    expect(screen.getByRole("switch", { name: "תזכורות באימייל" })).toBeChecked();
    expect(screen.getByRole("switch", { name: "עדכונים ומבצעים באימייל" })).not.toBeChecked();
    expect(screen.getByText("ההגדרות נשמרות בנשימה מיזוג אוויר.")).toBeInTheDocument();
  });

  it("records a withdrawal as a new choice with the text version", async () => {
    const api = renderProfile({
      [consents]: () => recorded({ purpose: "reminders", channel: "push", state: "withdrawn" }),
    });
    await userEvent.click(await screen.findByRole("switch", { name: "התראות בטלפון" }));
    await waitFor(() => expect(screen.getByRole("switch", { name: "התראות בטלפון" })).not.toBeChecked());
    const post = api.requests.findIndex((request) => request.url.endsWith("/me/consents"));
    expect(api.bodies[post]).toEqual({
      purpose: "reminders",
      channel: "push",
      state: "withdrawn",
      textVersion: "draft-2026-10-15",
    });
  });

  it("opts in to marketing by email", async () => {
    renderProfile({ [consents]: () => recorded({ purpose: "marketing", channel: "email", state: "granted" }) });
    await userEvent.click(await screen.findByRole("switch", { name: "עדכונים ומבצעים באימייל" }));
    await waitFor(() => expect(screen.getByRole("switch", { name: "עדכונים ומבצעים באימייל" })).toBeChecked());
  });

  it("puts the switch back and says so when the choice is not saved", async () => {
    renderProfile({ [consents]: problem(503, "http.503") });
    await userEvent.click(await screen.findByRole("switch", { name: "תזכורות באימייל" }));
    expect(await screen.findByText("הבחירה לא נשמרה. נסו שוב.")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "תזכורות באימייל" })).toBeChecked();
  });

  it("has no business consent switches for a customer, only the preferences link", async () => {
    renderProfile({ "POST /api/v1/session": { ...sampleMe, memberships: [] } });
    expect(await screen.findByRole("link", { name: /העדפות התראות/ })).toBeInTheDocument();
    expect(screen.queryByText("ההגדרות יופיעו אחרי ההצטרפות לעסק.")).not.toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "התראות בטלפון" })).not.toBeInTheDocument();
  });
});

describe("my details in the studio", () => {
  it("saves first name, last name and birth date with If-Match, clearing an emptied field", async () => {
    const profilePath = `/api/v1/organizations/${sampleMe.memberships[0]!.organization.id}/me/profile`;
    const api = renderProfile({
      [`PATCH ${profilePath}`]: (request: Request) =>
        request.json().then((body) => json({ ...sampleProfile, ...body, version: "3" })),
    });
    await userEvent.click(await screen.findByRole("button", { name: "הפרטים שלי" }));
    const dialog = screen.getByRole("dialog", { name: "הפרטים שלי" });
    expect(dialog).toHaveTextContent("הפרטים שנשימה מיזוג אוויר רואה עליכם");
    await userEvent.clear(within(dialog).getByRole("textbox", { name: "שם משפחה" }));
    await userEvent.type(within(dialog).getByRole("textbox", { name: "תאריך לידה" }), "02.04.1990");
    await userEvent.click(within(dialog).getByRole("button", { name: "שמירה" }));

    expect(await screen.findByText("הפרטים נשמרו")).toBeInTheDocument();
    const patch = api.requests.findIndex((request) => request.method === "PATCH");
    expect(api.requests[patch]!.headers.get("If-Match")).toBe("2");
    expect(api.bodies[patch]).toEqual({ givenName: "נגה", familyName: null, birthDate: "1990-04-02" });
  });
});
