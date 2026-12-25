import type { Schemas } from "@promarket/api-client";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, json, sampleMe } from "../../test/api";
import { signedInAuth } from "../../test/auth";
import { screenWidth } from "../../test/screens";

const org = "0199e5a1-0000-7000-8000-000000000003";
const base = `/api/v1/organizations/${org}/me/notifications`;

const report: Schemas["InboxItem"] = {
  id: "0199e5a1-0000-7000-8000-00000000a001",
  kind: "report.monthly",
  data: {},
  createdAt: "2026-12-01T07:00:00Z",
  readAt: null,
  title: "הדוח החודשי שלך מוכן",
  body: "בנובמבר: **120** צפיות בעמוד העסק ו־9 פניות.",
};

const trial: Schemas["InboxItem"] = {
  id: "0199e5a1-0000-7000-8000-00000000a002",
  kind: "nudge.trial_soon",
  data: {},
  createdAt: "2026-11-28T07:00:00Z",
  readAt: "2026-11-28T08:00:00Z",
  title: "תקופת הניסיון מסתיימת בעוד יומיים",
  body: "כדי שהעסק יישאר בחיפוש, [בחרו מסלול בעמוד המנוי](/o/neshima/billing).",
};

let restore: (() => void) | undefined;
afterEach(() => restore?.());

function renderAt(url: string, routesForApi: Record<string, unknown>, width = 1280) {
  restore = screenWidth(width);
  const api = apiStub({ "POST /api/v1/session": sampleMe, ...routesForApi });
  render(
    <App
      router={createMemoryRouter(routes, { initialEntries: [url] })}
      auth={signedInAuth()}
      apiUrl="https://api.test"
      fetch={api.fetch}
    />,
  );
  return api;
}

describe("the console's notices", () => {
  it.each([360, 1280])(
    "lists the business's notices with links to the right screen, at %i px",
    async (width) => {
      let items = [report, trial];
      const api = renderAt(
        "/o/neshima/notices",
        {
          [`GET ${base}`]: () => json({ items, unreadCount: items.filter((item) => !item.readAt).length }),
          [`POST ${base}/${report.id}/read`]: () => {
            items = items.map((item) => (item.id === report.id ? { ...item, readAt: "2026-12-01T09:00:00Z" } : item));
            return new Response(null, { status: 204 });
          },
        },
        width,
      );

      expect(await screen.findByRole("heading", { level: 1, name: "עדכונים" })).toBeInTheDocument();
      const list = await screen.findByRole("list", { name: "העדכונים של העסק" });
      const cards = within(list).getAllByRole("listitem");
      expect(cards).toHaveLength(2);

      const first = within(cards[0]!);
      expect(first.getByRole("heading", { name: "הדוח החודשי שלך מוכן" })).toBeInTheDocument();
      expect(first.getByText("120").tagName).toBe("STRONG");
      expect(first.getByRole("link", { name: "לדוח החודשי" })).toHaveAttribute("href", "/o/neshima/report");
      expect(first.getByRole("img", { name: "לא נקרא" })).toBeInTheDocument();

      const second = within(cards[1]!);
      expect(second.getByRole("link", { name: "בחרו מסלול בעמוד המנוי" })).toHaveAttribute(
        "href",
        "/o/neshima/billing",
      );
      expect(second.queryByRole("img", { name: "לא נקרא" })).not.toBeInTheDocument();

      await userEvent.click(first.getByRole("button", { name: "סימון כנקרא" }));
      expect(await screen.findAllByRole("listitem")).toHaveLength(2);
      expect(
        api.requests.some((request) => request.method === "POST" && request.url.endsWith(`${report.id}/read`)),
      ).toBe(true);
    },
    15_000,
  );

  it("shows an empty state when nothing came yet", async () => {
    renderAt("/o/neshima/notices", { [`GET ${base}`]: () => json({ items: [], unreadCount: 0 }) });
    expect(await screen.findByText("אין עדכונים עדיין")).toBeInTheDocument();
  });

  it("counts unread notices beside the menu link", async () => {
    renderAt("/o/neshima/notices", { [`GET ${base}`]: () => json({ items: [report], unreadCount: 1 }) });
    const link = await screen.findByRole("link", { name: /עדכונים/ });
    expect(await within(link).findByText("1")).toBeInTheDocument();
  });
});
