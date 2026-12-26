import type { Schemas } from "@promarket/api-client";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, json, problem } from "../../test/api";
import { signedOutAuth } from "../../test/auth";
import { screenWidth } from "../../test/screens";
import { priceLineText, yearsText } from "./publicBusiness";

const path = "/api/v1/public/businesses/mizug-hasharon";

const business: Schemas["PublicBusiness"] = {
  slug: "mizug-hasharon",
  displayName: "מיזוג השרון",
  about: "מתקינים ומתקנים מזגנים בשרון.\nשירות מהיר.",
  yearsInBusiness: 12,
  verified: true,
  trades: [{ id: "00000000-0000-7000-8000-00000000c001", slug: "mizug-avir", name: "מיזוג אוויר", licensed: false }],
  cities: [
    { id: "00000000-0000-7000-8000-00000000d001", slug: "raanana", name: "רעננה", area: "sharon" },
    { id: "00000000-0000-7000-8000-00000000d004", slug: "herzliya", name: "הרצליה", area: "sharon" },
  ],
  priceLines: [
    { id: "0199e5a1-0000-7000-8000-000000000a01", label: "ביקור טכנאי", priceFromIls: 250, priceToIls: null },
    { id: "0199e5a1-0000-7000-8000-000000000a02", label: "התקנת מזגן", priceFromIls: 900, priceToIls: 1500 },
  ],
  pictures: [{ url: "https://media.test/large/1.webp?signed", caption: "מזגן בסלון" }],
  rating: { count: 0, overall: null, quality: null, price: null, time: null, attitude: null },
  responseMinutes: 45,
  phone: null,
  emergency: false,
  hours: null,
};

const noReviews = { rating: business.rating, items: [], nextBefore: null };

function renderPage(url: string, routesOfApi: Record<string, unknown>) {
  const stub = apiStub(routesOfApi);
  render(
    <div dir="rtl">
      <App
        router={createMemoryRouter(routes, { initialEntries: [url] })}
        auth={signedOutAuth()}
        apiUrl="https://api.test"
        fetch={stub.fetch}
      />
    </div>,
  );
  return stub;
}

let restoreWidth: (() => void) | null = null;
afterEach(() => {
  restoreWidth?.();
  restoreWidth = null;
});

describe("the public business page /p/<slug> (M-2)", () => {
  it.each([360, 1280])("shows a published page to a visitor who is not signed in, at %i px", async (width) => {
    restoreWidth = screenWidth(width);
    const stub = renderPage("/p/mizug-hasharon", { [`GET ${path}`]: business, [`GET ${path}/reviews`]: noReviews });

    expect(await screen.findByRole("heading", { level: 1, name: "מיזוג השרון" })).toBeInTheDocument();
    expect(screen.getByText("עסק מאומת")).toBeInTheDocument();
    expect(screen.getByText("מיזוג אוויר")).toBeInTheDocument();
    expect(screen.getByText("12 שנים בתחום")).toBeInTheDocument();
    expect(screen.getByText("משיבים תוך כ־45 דקות")).toBeInTheDocument();
    expect(screen.getByText(/מתקינים ומתקנים מזגנים בשרון/)).toBeInTheDocument();

    const cities = screen.getByRole("region", { name: "אזורי שירות" });
    expect(within(cities).getByText("רעננה")).toBeInTheDocument();
    expect(within(cities).getByText("הרצליה")).toBeInTheDocument();

    const prices = within(screen.getByRole("region", { name: "מחירון" })).getAllByRole("listitem");
    expect(prices.map((row) => row.textContent)).toEqual([
      `ביקור טכנאי${priceLineText(business.priceLines[0]!)}`,
      `התקנת מזגן${priceLineText(business.priceLines[1]!)}`,
    ]);

    expect(screen.getByRole("img", { name: "מזגן בסלון" })).toHaveAttribute("src", business.pictures[0]!.url);
    expect(document.title).toBe("מיזוג השרון | ProMarket");
    // Public reads only, without a token: the page, then its reviews.
    expect(await screen.findByText("רק לקוחות שהעסק עבד איתם יכולים לכתוב ביקורת.")).toBeInTheDocument();
    expect(stub.requests.map((r) => new URL(r.url).pathname)).toEqual([path, `${path}/reviews`]);
    expect(stub.requests.every((r) => !r.headers.has("Authorization"))).toBe(true);
  });

  it.each([360, 1280])(
    "shows the call and WhatsApp buttons beside the inquiry button, and counts a tap, at %i px",
    async (width) => {
      restoreWidth = screenWidth(width);
      const stub = renderPage("/p/mizug-hasharon", {
        [`GET ${path}`]: { ...business, phone: "+972502345678" },
        [`GET ${path}/reviews`]: noReviews,
        [`POST ${path}/contact-events`]: new Response(null, { status: 204 }),
      });

      const call = await screen.findByRole("link", { name: /התקשרו/ });
      expect(call).toHaveAttribute("href", "tel:+972502345678");
      expect(call).toHaveAccessibleName("התקשרו אל 050-2345678");
      const whatsApp = screen.getByRole("link", { name: /WhatsApp/ });
      expect(whatsApp.getAttribute("href")).toMatch(/^https:\/\/wa\.me\/972502345678\?text=/);
      expect(whatsApp).toHaveAttribute("target", "_blank");
      expect(whatsApp).toHaveAttribute("rel", "noopener noreferrer");
      expect(screen.getByRole("link", { name: "שליחת פנייה" })).toBeInTheDocument();

      // A tap is counted as its kind only: no body about the person, no token.
      call.addEventListener("click", (event) => event.preventDefault());
      await userEvent.click(call);
      const counted = stub.requests.find((r) => r.method === "POST");
      expect(new URL(counted!.url).pathname).toBe(`${path}/contact-events`);
      expect(stub.bodies[stub.requests.indexOf(counted!)]).toEqual({ kind: "call" });
      expect(counted!.headers.has("Authorization")).toBe(false);
    },
  );

  it("shows no call or WhatsApp button when the business keeps its phone off the page", async () => {
    renderPage("/p/mizug-hasharon", { [`GET ${path}`]: business, [`GET ${path}/reviews`]: noReviews });
    expect(await screen.findByRole("link", { name: "שליחת פנייה" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /התקשרו/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /WhatsApp/ })).not.toBeInTheDocument();
  });

  it("shows the hours, the open-now badge in Jerusalem time and the emergency flag", async () => {
    const hours = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      weekday,
      ranges: weekday === 6 ? [] : [{ opens: "08:00", closes: "17:00" }],
    }));
    const realNow = Date.now;
    // Wednesday 2026-12-23 10:00 in Jerusalem.
    Date.now = () => new Date("2026-12-23T08:00:00Z").getTime();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-23T08:00:00Z"));
    try {
      renderPage("/p/mizug-hasharon", {
        [`GET ${path}`]: { ...business, hours, emergency: true },
        [`GET ${path}/reviews`]: noReviews,
      });
      const card = await screen.findByRole("region", { name: "שעות פעילות" });
      expect(within(card).getByText("שירות חירום 24/7")).toBeInTheDocument();
      expect(within(card).getByText("פתוח עכשיו · עד 17:00")).toBeInTheDocument();
      expect(within(card).getByText("יום שבת").nextSibling).toHaveTextContent("סגור");
      expect(within(card).getByText("יום רביעי").closest("li")).toHaveAttribute("aria-current", "date");
      expect(screen.getAllByText("פתוח עכשיו").length).toBeGreaterThan(0);
      expect(screen.getAllByText("שירות חירום 24/7").length).toBe(2);
    } finally {
      vi.useRealTimers();
      Date.now = realNow;
    }
  });

  it("says when the business has not filled its page yet", async () => {
    renderPage("/p/mizug-hasharon", {
      [`GET ${path}`]: { ...business, about: null, priceLines: [], pictures: [], cities: [] },
    });

    expect(await screen.findByText("העסק עוד לא הוסיף פרטים לעמוד")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "מחירון" })).not.toBeInTheDocument();
  });

  it("shows not found for an unknown or unpublished business", async () => {
    renderPage("/p/mizug-hasharon", { [`GET ${path}`]: problem(404, "business.not_found") });
    expect(await screen.findByRole("heading", { name: "העסק לא נמצא" })).toBeInTheDocument();
  });

  it("keeps one contact button in a fixed bar on a phone, and links to the page's parts", async () => {
    restoreWidth = screenWidth(360);
    renderPage("/p/mizug-hasharon", { [`GET ${path}`]: business, [`GET ${path}/reviews`]: noReviews });
    await screen.findByRole("heading", { level: 1, name: "מיזוג השרון" });
    const contact = screen.getAllByRole("link", { name: "שליחת פנייה" });
    expect(contact).toHaveLength(1);
    expect(contact[0]).toHaveAttribute("href", "/p/mizug-hasharon/contact");
    expect(contact[0]!.closest("div")?.textContent).toContain("החל מ־");
    const anchors = screen.getByRole("navigation", { name: "באותו עמוד" });
    expect(within(anchors).getByRole("link", { name: "מחירון" })).toHaveAttribute("href", "#business-prices");
    expect(within(anchors).getByRole("link", { name: "ביקורות" })).toHaveAttribute("href", "#business-reviews");
  });

  it("goes back to the page before, and to the home page when opened directly", async () => {
    const stub = apiStub({ [`GET ${path}`]: business, [`GET ${path}/reviews`]: noReviews });
    const router = createMemoryRouter(routes, {
      initialEntries: ["/mizug-avir", "/p/mizug-hasharon"],
      initialIndex: 1,
    });
    render(
      <div dir="rtl">
        <App router={router} auth={signedOutAuth()} apiUrl="https://api.test" fetch={stub.fetch} />
      </div>,
    );
    await screen.findByRole("heading", { level: 1, name: "מיזוג השרון" });
    // The memory history keeps a key for each entry, so this entry has an earlier page: one step back.
    await userEvent.click(screen.getByRole("button", { name: "חזרה" }));
    expect(router.state.location.pathname).toBe("/mizug-avir");
  });

  it("does not call the API for a slug the API never writes", async () => {
    const stub = renderPage("/p/Not_A_Slug", {});
    expect(await screen.findByRole("heading", { name: "העסק לא נמצא" })).toBeInTheDocument();
    expect(stub.requests).toHaveLength(0);
  });

  it("offers a retry when the read fails, and shows the page once it works", async () => {
    let calls = 0;
    renderPage("/p/mizug-hasharon", {
      [`GET ${path}`]: () => (++calls <= 2 ? problem(503, "service.unavailable") : json(business)),
    });

    // The query retries a 5xx once, after about a second, before it shows the error.
    const retry = await screen.findByRole("button", { name: "נסו שוב" }, { timeout: 4000 });
    expect(screen.getByRole("heading", { name: "העמוד לא נטען" })).toBeInTheDocument();
    await userEvent.click(retry);
    expect(await screen.findByRole("heading", { level: 1, name: "מיזוג השרון" })).toBeInTheDocument();
  });
});

describe("price and years text", () => {
  const line = (priceFromIls: number | null, priceToIls: number | null) => ({
    id: "x",
    label: "x",
    priceFromIls,
    priceToIls,
  });

  it("writes whole shekels, a range, a from price, an up-to price, or asks for a quote", () => {
    expect(priceLineText(line(250, null))).toMatch(/^החל מ־.*250/);
    expect(priceLineText(line(null, 1500))).toMatch(/^עד .*1,500/);
    expect(priceLineText(line(900, 1500))).toMatch(/900.*–.*1,500/);
    expect(priceLineText(line(300, 300))).not.toContain("–");
    // The same "250 ₪" as the console's editor preview: the number, a no-break space, the sign.
    expect(priceLineText(line(250, null))).toBe("החל מ־250\u00a0₪");
    expect(priceLineText(line(null, null))).toBe("לפי הצעת מחיר");
  });

  it("names the years in business, and nothing in the first year", () => {
    expect(yearsText(null)).toBeNull();
    expect(yearsText(0)).toBeNull();
    expect(yearsText(1)).toBe("שנה אחת בתחום");
    expect(yearsText(7)).toBe("7 שנים בתחום");
  });
});
