import type { Schemas } from "@promarket/api-client";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, sampleMe } from "../../test/api";
import { signedInAuth } from "../../test/auth";
import { screenWidth } from "../../test/screens";
import { badgeHtml, badgeLine, whatsappHref, whatsappText } from "./share";

const studio = sampleMe.memberships[0]!;
const base = `/api/v1/organizations/${studio.organization.id}/business`;
const owner = {
  ...sampleMe,
  memberships: [{ ...studio, permissions: [...studio.permissions, "marketplace.page.edit"] }],
};

const page: Schemas["BusinessPage"] = {
  slug: "neshima",
  displayName: "נשימה מיזוג אוויר",
  about: null,
  yearsInBusiness: null,
  verificationStatus: "approved",
  listing: { listed: true, missing: [] },
  trades: [],
  cities: [],
  priceLines: [],
  pictureCount: 1,
  version: "3",
  published: true,
};

const reviews: Schemas["BusinessReviewPage"] = {
  rating: { count: 23, overall: 4.8, quality: 5, price: 4, time: 5, attitude: 5 },
  items: [],
  nextBefore: null,
};

let restore: (() => void) | undefined;
beforeEach(() => vi.stubEnv("VITE_CLIENT_URL", "https://promarket.test"));
afterEach(() => {
  restore?.();
  vi.unstubAllEnvs();
});

function renderShare(width = 1280, listed = true) {
  restore = screenWidth(width);
  const api = apiStub({
    "POST /api/v1/session": owner,
    [`GET ${base}/page`]: { ...page, listing: { listed, missing: listed ? [] : ["picture"] } },
    [`GET ${base}/reviews`]: reviews,
  });
  render(
    <App
      router={createMemoryRouter(routes, { initialEntries: ["/o/neshima/share"] })}
      auth={signedInAuth()}
      apiUrl="https://api.test"
      fetch={api.fetch}
    />,
  );
}

describe("the share kit (OPS-2)", () => {
  it.each([360, 1280])(
    "offers the link, a WhatsApp message, the QR download, the badge and the review request shortcut, at %i px",
    async (width) => {
      renderShare(width);
      expect(await screen.findByRole("heading", { level: 1, name: "שיתוף הדף" })).toBeInTheDocument();
      expect(await screen.findByDisplayValue("https://promarket.test/p/neshima")).toBeInTheDocument();

      const whatsapp = screen.getByRole("link", { name: "שליחה בוואטסאפ" });
      const href = whatsapp.getAttribute("href")!;
      expect(href.startsWith("https://wa.me/?text=")).toBe(true);
      expect(decodeURIComponent(href)).toContain("https://promarket.test/p/neshima");
      expect(decodeURIComponent(href)).toContain("נשימה מיזוג אוויר");

      expect(screen.getByRole("img", { name: "קוד QR שפותח את דף העסק" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "הורדת QR כתמונה" })).toBeInTheDocument();

      await waitFor(() =>
        expect(screen.getByTestId("badge-preview")).toHaveTextContent("★ 4.8 · 23 ביקורות ב־ProMarket"),
      );
      expect((screen.getByLabelText("קוד להדבקה") as HTMLTextAreaElement).value).toContain(
        "https://promarket.test/p/neshima",
      );

      expect(screen.getByRole("link", { name: "בקשת ביקורת מלקוח" })).toHaveAttribute(
        "href",
        "/o/neshima/reviews?tab=requests",
      );
    },
    20_000,
  );

  it("is in the console menu and warns while the page is not listed yet", async () => {
    renderShare(1280, false);
    expect(await screen.findByText(/הדף עוד לא מופיע בחיפוש/)).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "שיתוף הדף" }).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole("link", { name: "להשלמת הדף" }));
  });

  it("explains when the customer app's address is not configured", async () => {
    vi.stubEnv("VITE_CLIENT_URL", "");
    renderShare();
    expect(await screen.findByText(/כתובת אתר הלקוחות עוד לא הוגדרה/)).toBeInTheDocument();
  });
});

describe("share texts", () => {
  it("builds the WhatsApp link, the badge line and escaped badge HTML", () => {
    expect(whatsappHref(whatsappText("אבי & בניו", "https://x.test/p/a"))).toContain("%26");
    expect(badgeLine(undefined)).toBe("מוזמנים לראות אותנו ב־ProMarket");
    expect(badgeLine({ count: 0, overall: null })).toBe("מוזמנים לראות אותנו ב־ProMarket");
    expect(badgeLine({ count: 1, overall: 5 })).toBe("★ 5.0 · ביקורת אחת ב־ProMarket");
    const html = badgeHtml("https://x.test/p/a?x=1&y=2", "<b>");
    expect(html).toContain("x=1&amp;y=2");
    expect(html).toContain("&lt;b&gt;");
  });
});
