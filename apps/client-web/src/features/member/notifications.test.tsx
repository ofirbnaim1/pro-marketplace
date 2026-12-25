import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, json, problem, sampleMe, signedInRoutes } from "../../test/api";
import { signedInAuth } from "../../test/auth";

const preferencesRoute = `/api/v1/organizations/${sampleMe.memberships[0]!.organization.id}/me/notification-preferences`;

const defaults = {
  groups: [
    { group: "bookings", channels: { inbox: true, push: true } },
    { group: "reminders", channels: { inbox: true, push: true } },
    { group: "studio", channels: { inbox: true, push: true } },
    { group: "celebrations", channels: { inbox: true, push: true } },
  ],
  reminders: { classTomorrow: true, classSoon: true, passEnding: true, entriesLow: true },
  quietHours: null,
  studioQuietHours: { startsLocal: "22:00", endsLocal: "08:00" },
  studioReminders: { classTomorrow: true, classSoon: true, passEnding: true, entriesLow: false },
  timeZone: "Asia/Jerusalem",
  version: "3",
};

function renderAt(path: string, routesForApi: Record<string, unknown> = {}) {
  const api = apiStub({ ...signedInRoutes, [`GET ${preferencesRoute}`]: defaults, ...routesForApi });
  render(
    <App
      router={createMemoryRouter(routes, { initialEntries: [path] })}
      auth={signedInAuth()}
      apiUrl="https://api.test"
      fetch={api.fetch}
    />,
  );
  return api;
}

describe("notification preferences", () => {
  it("opens from the profile", async () => {
    renderAt("/me");
    await userEvent.click(await screen.findByRole("link", { name: /העדפות התראות/ }));
    expect(await screen.findByRole("heading", { level: 1, name: "העדפות התראות" })).toBeInTheDocument();
  });

  it("shows push per group without the studio groups and reminders, and the business's quiet hours", async () => {
    renderAt("/me/notifications");
    expect(await screen.findByRole("switch", { name: "הפניות שלי: התראה בטלפון" })).toBeChecked();
    // The row's hint is the switch's description, so a screen reader hears it once, with the switch.
    expect(screen.getByRole("switch", { name: "הפניות שלי: התראה בטלפון" })).toHaveAccessibleDescription(
      "תשובות ועדכונים על פניות ששלחת לבעלי מקצוע",
    );
    expect(screen.getByRole("switch", { name: "הודעות מהעסק: התראה בטלפון" })).toBeChecked();
    // Three groups only: no celebrations and no class or pass reminders (docs/57, C-4).
    expect(screen.getAllByRole("switch")).toHaveLength(3);
    expect(document.body).not.toHaveTextContent(/שיעור|כרטיסייה/);
    expect(screen.getByRole("radio", { name: /כמו שהעסק קבע/ })).toBeChecked();
    expect(screen.getByText("22:00–08:00")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "שמירה" })).toBeDisabled();
  });

  it("saves the changes with the version it read", async () => {
    const api = renderAt("/me/notifications", {
      [`PUT ${preferencesRoute}`]: (request: Request) =>
        request
          .clone()
          .json()
          .then((body) => json({ ...defaults, ...body, version: "4" })),
    });
    await userEvent.click(await screen.findByRole("switch", { name: "הודעות מהעסק: התראה בטלפון" }));
    await userEvent.click(screen.getByRole("radio", { name: "שעות משלי" }));
    await userEvent.click(screen.getByRole("button", { name: "שמירה" }));

    expect(await screen.findByText("ההעדפות נשמרו")).toBeInTheDocument();
    const put = api.requests.findIndex((request) => request.method === "PUT");
    expect(api.requests[put]!.headers.get("If-Match")).toBe("3");
    expect(api.bodies[put]).toEqual({
      groups: [
        { group: "bookings", channels: { inbox: true, push: true } },
        { group: "reminders", channels: { inbox: true, push: true } },
        { group: "studio", channels: { inbox: true, push: false } },
        { group: "celebrations", channels: { inbox: true, push: true } },
      ],
      reminders: { classTomorrow: true, classSoon: true, passEnding: true, entriesLow: true },
      quietHours: { startsLocal: "22:00", endsLocal: "08:00" },
    });
  });

  it("refuses an own window that starts and ends at the same time", async () => {
    renderAt("/me/notifications");
    await userEvent.click(await screen.findByRole("radio", { name: "שעות משלי" }));
    const until = screen.getByRole("combobox", { name: "עד" });
    await userEvent.clear(until);
    await userEvent.type(until, "22:00{Enter}");
    await waitFor(() => expect(screen.getByRole("button", { name: "שמירה" })).toBeDisabled());
    expect(screen.getByText("שעת הסיום צריכה להיות שונה משעת ההתחלה.")).toBeInTheDocument();
  });

  it("explains a stale version", async () => {
    renderAt("/me/notifications", { [`PUT ${preferencesRoute}`]: problem(409, "concurrency.conflict") });
    await userEvent.click(await screen.findByRole("switch", { name: "תזכורות: התראה בטלפון" }));
    await userEvent.click(screen.getByRole("button", { name: "שמירה" }));
    expect(await screen.findByText(/ההעדפות השתנו במכשיר אחר/)).toBeInTheDocument();
  });

  it("says so when the preferences cannot be read", async () => {
    renderAt("/me/notifications", { [`GET ${preferencesRoute}`]: problem(500, "http.500") });
    // One retry before the error shows.
    expect(
      await screen.findByText("לא הצלחנו לטעון את ההעדפות. נסו שוב מאוחר יותר.", undefined, { timeout: 4000 }),
    ).toBeInTheDocument();
  });
});

describe("account notification preferences (a customer without a business)", () => {
  const customer = { "POST /api/v1/session": { ...sampleMe, memberships: [] } };
  const account = { inquiryRepliesPush: true, reviewRequestsPush: true, version: "0" };

  it("shows the two push switches on the account, with the inbox always on", async () => {
    renderAt("/me/notifications", { ...customer, "GET /api/v1/me/notification-preferences": account });
    expect(await screen.findByRole("switch", { name: "תשובות לפניות שלי: התראה בטלפון" })).toBeChecked();
    expect(screen.getByRole("switch", { name: "בקשות לביקורת: התראה בטלפון" })).toBeChecked();
    expect(screen.getByText(/מגיעות תמיד גם לאפליקציה/)).toBeInTheDocument();
    expect(screen.queryByText("ההגדרות יופיעו אחרי ההצטרפות לעסק.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "שמירה" })).toBeDisabled();
  });

  it("saves a switch with the version it read", async () => {
    const api = renderAt("/me/notifications", {
      ...customer,
      "GET /api/v1/me/notification-preferences": account,
      "PUT /api/v1/me/notification-preferences": (request: Request) =>
        request
          .clone()
          .json()
          .then((body) => json({ ...account, ...body, version: "1" })),
    });
    await userEvent.click(await screen.findByRole("switch", { name: "בקשות לביקורת: התראה בטלפון" }));
    await userEvent.click(screen.getByRole("button", { name: "שמירה" }));
    expect(await screen.findByText("ההעדפות נשמרו")).toBeInTheDocument();
    const put = api.requests.findIndex((request) => request.method === "PUT");
    expect(api.requests[put]!.headers.get("If-Match")).toBe("0");
    expect(api.bodies[put]).toEqual({ inquiryRepliesPush: true, reviewRequestsPush: false });
  });
});
