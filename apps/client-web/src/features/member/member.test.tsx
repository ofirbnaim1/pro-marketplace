import type { AuthClient } from "@promarket/api-client/auth";
import type { Schemas } from "@promarket/api-client";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, problem } from "../../test/api";
import { signedInAuth } from "../../test/auth";
import { createStudio, organizationId, testNow, type StudioOptions } from "../../test/studio";

function renderAt(url: string, { auth = signedInAuth(), ...options }: StudioOptions & { auth?: AuthClient } = {}) {
  const studio = createStudio(options);
  const api = apiStub(studio.routes);
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  render(
    <div dir="rtl">
      <App router={router} auth={auth} apiUrl="https://api.test" fetch={api.fetch} now={testNow} />
    </div>,
  );
  return { router, studio, api };
}

const announcement = (id: string, extra: Partial<Schemas["InboxItem"]> = {}): Schemas["InboxItem"] => ({
  id,
  kind: "studio.announcement",
  data: {},
  createdAt: "2026-10-13T08:30:00Z",
  readAt: null,
  title: "שעות פתיחה חדשות",
  text: "**פתוחים** גם בשישי",
  ...extra,
});

describe("member home", () => {
  it("greets the member and says the search for professionals is coming", async () => {
    renderAt("/");
    expect(await screen.findByRole("heading", { level: 1, name: "צהריים טובים, נגה" })).toBeInTheDocument();
    expect(screen.getByText("ProMarket — בקרוב: חיפוש בעלי מקצוע")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "נר, הפרופיל שלי" })).toHaveAttribute("href", "/profile");
  });

  it("counts unread notices on the bell", async () => {
    renderAt("/", { inbox: [announcement("0199e5a1-0000-7000-8000-000000000a01")] });
    expect(await screen.findByRole("link", { name: "התראות, אחת חדשה" })).toHaveAttribute("href", "/inbox");
  });

  it("marks the current page in the menu, with no studio booking tabs", async () => {
    renderAt("/");
    const nav = await screen.findByRole("navigation", { name: "ניווט" });
    expect(within(nav).getByRole("link", { name: "בית" })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "פרופיל" })).not.toHaveAttribute("aria-current");
    expect(within(nav).queryByRole("link", { name: "הזמנות" })).toBeNull();
    expect(within(nav).queryByRole("link", { name: "הרשמה לשיעור" })).toBeNull();
  });

  it("sends the studio's old screens to not-found", async () => {
    for (const path of ["/book", "/bookings", "/classes/x", "/profile/health", "/milestone/10"]) {
      const { router } = renderAt(path);
      expect(await screen.findByRole("heading", { level: 1, name: "הדף לא נמצא" })).toBeInTheDocument();
      expect(router.state.location.pathname).toBe(path);
      cleanup();
    }
  });
});

describe("the inbox", () => {
  it("shows an announcement's subject and text", async () => {
    renderAt("/inbox", { inbox: [announcement("0199e5a1-0000-7000-8000-000000000a0b")] });
    const list = await screen.findByRole("list", { name: "התראות" });
    const [item] = within(list).getAllByRole("listitem");
    expect(item).toHaveTextContent("שעות פתיחה חדשות");
    expect(within(item!).getByText("פתוחים", { selector: "strong" })).toBeInTheDocument();
    expect(item).toHaveTextContent("11:30");
  });

  it("leaves out kinds it does not know, the studio's class and pass kinds included", async () => {
    renderAt("/inbox", {
      inbox: [
        announcement("0199e5a1-0000-7000-8000-000000000a01"),
        { ...announcement("0199e5a1-0000-7000-8000-000000000a02"), kind: "booking.promoted", title: "ישן" },
      ],
    });
    const list = await screen.findByRole("list", { name: "התראות" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(within(list).queryByText("ישן")).toBeNull();
  });

  it("marks a notice read once it is shown, keeping it new for this visit", async () => {
    const id = "0199e5a1-0000-7000-8000-000000000a08";
    const { api, studio } = renderAt("/inbox", { inbox: [announcement(id)] });
    const list = await screen.findByRole("list", { name: "התראות" });
    await waitFor(() => expect(studio.inbox[0]!.readAt).not.toBeNull());
    const posts = api.requests.filter((request) => request.method === "POST" && request.url.endsWith("/read"));
    expect(posts).toHaveLength(1);
    expect(posts[0]!.url).toContain(`/notifications/${id}/read`);
    expect(within(list).getByText("חדש")).toBeInTheDocument();
  });

  it("tries marking read once more when the API is briefly unavailable", async () => {
    const id = "0199e5a1-0000-7000-8000-000000000a09";
    const { api, studio } = renderAt("/inbox", { inbox: [announcement(id)] });
    const route = `POST /api/v1/organizations/${organizationId}/me/notifications/${id}/read`;
    const markRead = studio.routes[route] as (request: Request) => Response;
    let calls = 0;
    // A throttled Lambda answers 503 the first time.
    studio.routes[route] = (request: Request) => (++calls === 1 ? problem(503, "http.503") : markRead(request));
    await waitFor(() => expect(studio.inbox[0]!.readAt).not.toBeNull(), { timeout: 3000 });
    expect(api.requests.filter((request) => request.url.endsWith(`/${id}/read`))).toHaveLength(2);
  });

  it("says when there are no notifications", async () => {
    renderAt("/inbox");
    expect(await screen.findByText("אין התראות")).toBeInTheDocument();
  });
});

describe("profile", () => {
  it("shows the member and the settings, without the studio's passes, buddies or health declaration", async () => {
    renderAt("/profile");
    expect(await screen.findByRole("heading", { level: 1, name: "נגה רוזן" })).toBeInTheDocument();
    expect(await screen.findByRole("switch", { name: "התראות בדחיפה" })).toBeChecked();
    expect(screen.getByRole("link", { name: /העדפות התראות/ })).toHaveAttribute("href", "/profile/notifications");
    expect(screen.queryByRole("region", { name: "הכרטיסייה שלך" })).toBeNull();
    expect(screen.queryByText("הצהרת בריאות")).toBeNull();
    expect(screen.queryByText("יעד חודשי")).toBeNull();
  });

  it("says when an action is not built yet", async () => {
    renderAt("/profile");
    await userEvent.click(await screen.findByRole("button", { name: "קבלות ותשלומים" }));
    expect(await screen.findByText("האפשרות הזו תגיע בקרוב")).toBeInTheDocument();
  });

  it("signs out through the Hosted UI and lands on the sign-in page", async () => {
    const redirect = vi.fn();
    const { router } = renderAt("/profile", { auth: signedInAuth({ redirect }) });
    await userEvent.click(await screen.findByRole("button", { name: "התנתקות" }));
    expect(redirect).toHaveBeenCalledWith(
      expect.stringMatching(/^https:\/\/promarket-test\.auth\..+\/logout\?client_id=test-client&logout_uri=/),
    );
    expect(router.state.location.pathname).toBe("/login");
  });
});
