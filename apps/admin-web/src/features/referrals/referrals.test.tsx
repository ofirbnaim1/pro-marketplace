import type { Schemas } from "@promarket/api-client";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, json, sampleMe } from "../../test/api";
import { signedInAuth } from "../../test/auth";
import { screenWidth } from "../../test/screens";
import { captureReferral, codeFromSearch, readReferral, referralStorageKey } from "./referral";

const studio = sampleMe.memberships[0]!;
const referralsPath = `GET /api/v1/organizations/${studio.organization.id}/billing/referrals`;

const overview: Schemas["ReferralOverview"] = {
  code: "K7M2XQ4P",
  creditsThisYear: 1,
  capPerYear: 12,
  invited: [
    { businessName: "מיזוג השרון", status: "credited", joinedAt: "2026-12-20T09:00:00Z" },
    { businessName: "אינסטלציה בנגב", status: "joined", joinedAt: "2026-12-22T09:00:00Z" },
    { businessName: "חשמל דן", status: "paid", joinedAt: "2026-12-10T09:00:00Z" },
  ],
};

let restore: (() => void) | undefined;
beforeEach(() => window.localStorage.clear());
afterEach(() => {
  restore?.();
  window.localStorage.clear();
});

function renderAt(url: string, routesForApi: Record<string, unknown>, width = 1280) {
  restore = screenWidth(width);
  const api = apiStub({ "POST /api/v1/session": sampleMe, ...routesForApi });
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  render(<App router={router} auth={signedInAuth()} apiUrl="https://api.test" fetch={api.fetch} />);
  return { api, router };
}

describe("the invite screen", () => {
  it.each([360, 1280])(
    "shows the link, the WhatsApp share and the invited businesses by name and status, at %i px",
    async (width) => {
      renderAt("/o/neshima/referrals", { [referralsPath]: overview }, width);

      expect(await screen.findByRole("heading", { level: 1, name: "הזמנת בעלי מקצוע" })).toBeInTheDocument();
      const link = await screen.findByRole("textbox", { name: "הקישור שלכם" });
      expect((link as HTMLInputElement).value).toBe(`${window.location.origin}/?ref=K7M2XQ4P`);
      expect(screen.getByRole("button", { name: /העתקה/ })).toBeInTheDocument();

      const whatsapp = screen.getByRole("link", { name: "שליחה ב־WhatsApp" });
      const href = whatsapp.getAttribute("href")!;
      expect(href.startsWith("https://wa.me/?text=")).toBe(true);
      const text = decodeURIComponent(href.slice("https://wa.me/?text=".length));
      expect(text).toContain("ProMarket");
      expect(text).toContain("?ref=K7M2XQ4P");

      const invited = screen.getByRole("region", { name: "עסקים שהזמנתם" });
      const rows = within(invited).getAllByRole("listitem");
      expect(rows).toHaveLength(3);
      expect(within(rows[0]!).getByText("מיזוג השרון")).toBeInTheDocument();
      expect(within(rows[0]!).getByText("קיבלתם חודש חינם")).toBeInTheDocument();
      expect(within(rows[1]!).getByText("הצטרף")).toBeInTheDocument();
      expect(within(rows[2]!).getByText("שילם")).toBeInTheDocument();
      expect(screen.getByText(/קיבלתם 1 מתוך 12 חודשי חינם/)).toBeInTheDocument();
    },
    20_000,
  );

  it("says so when nobody joined yet", async () => {
    renderAt("/o/neshima/referrals", { [referralsPath]: { ...overview, invited: [], creditsThisYear: 0 } });
    expect(await screen.findByText(/עוד לא הצטרף עסק מהקישור שלכם/)).toBeInTheDocument();
  });

  it("is in the menu for those who see billing", async () => {
    renderAt("/o/neshima/referrals", { [referralsPath]: overview });
    const nav = await screen.findByRole("navigation", { name: "ניהול העסק" });
    expect(within(nav).getByRole("link", { name: "הזמנת בעלי מקצוע" })).toHaveAttribute("href", "/o/neshima/referrals");
  });
});

describe("keeping ?ref= through sign-in", () => {
  it("reads only codes the program could have made", () => {
    expect(codeFromSearch("?ref=k7m2xq4p")).toBe("K7M2XQ4P");
    expect(codeFromSearch("?x=1&ref=ABCDEF")).toBe("ABCDEF");
    expect(codeFromSearch("?ref=short")).toBeNull();
    expect(codeFromSearch("?ref=<script>alert(1)</script>")).toBeNull();
    expect(codeFromSearch("")).toBeNull();
  });

  it("keeps a code for 30 days and drops an older one", () => {
    captureReferral("?ref=K7M2XQ4P");
    expect(readReferral()).toBe("K7M2XQ4P");
    window.localStorage.setItem(
      referralStorageKey,
      JSON.stringify({ code: "K7M2XQ4P", at: Date.now() - 31 * 24 * 60 * 60 * 1000 }),
    );
    expect(readReferral()).toBeNull();
    window.localStorage.setItem(referralStorageKey, "not json");
    expect(readReferral()).toBeNull();
  });

  it("captures the code from the address, sends it when the business is opened, and forgets it", async () => {
    const created = { id: "0199e5a1-0000-7000-8000-000000000011", slug: "studio-ofri", displayName: "עסק עפרי" };
    const { router, api } = renderAt("/select-organization?ref=k7m2xq4p", {
      "POST /api/v1/session": { ...sampleMe, memberships: [] },
      "POST /api/v1/organizations": () =>
        json(
          {
            ...created,
            status: "active",
            countryCode: "IL",
            defaultLocale: "he-IL",
            timeZone: "Asia/Jerusalem",
            currencyCode: "ILS",
            joinLinkEnabled: false,
            createdAt: "2026-12-25T08:00:00Z",
            version: "0",
          },
          201,
        ),
    });
    expect(await screen.findByText(/הגעתם בהזמנה של בעל מקצוע/)).toBeInTheDocument();
    expect(readReferral()).toBe("K7M2XQ4P");

    await userEvent.type(screen.getByRole("textbox", { name: /שם העסק/ }), "עסק עפרי");
    await userEvent.type(screen.getByRole("textbox", { name: /כתובת/ }), "studio-ofri");
    await userEvent.click(screen.getByRole("button", { name: "פתיחת העסק והמשך להקמה" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/o/studio-ofri/start"));
    const post = api.requests.findIndex((r) => r.method === "POST" && r.url.endsWith("/api/v1/organizations"));
    expect(api.bodies[post]).toEqual({
      displayName: "עסק עפרי",
      slug: "studio-ofri",
      timeZone: "Asia/Jerusalem",
      defaultLocale: "he-IL",
      referralCode: "K7M2XQ4P",
    });
    expect(readReferral()).toBeNull();
  });
});
