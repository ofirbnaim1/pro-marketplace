import type { Schemas } from "@promarket/api-client";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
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
beforeEach(() => sessionStorage.clear());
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
    expect(screen.getByText("עונה בדרך כלל תוך 45 דקות")).toBeInTheDocument();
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
    expect(stub.requests.map((r) => `${r.method} ${new URL(r.url).pathname}`).sort()).toEqual(
      [`GET ${path}`, `GET ${path}/reviews`, `POST ${path}/view`].sort(),
    );
    expect(stub.requests.every((r) => !r.headers.has("Authorization"))).toBe(true);
  });

  it("counts the visit once per browser session, with nothing about the visitor, and never breaks the page", async () => {
    const views = (stub: ReturnType<typeof renderPage>) => stub.requests.filter((r) => r.method === "POST");
    const first = renderPage("/p/mizug-hasharon", {
      [`GET ${path}`]: business,
      [`GET ${path}/reviews`]: noReviews,
      [`POST ${path}/view`]: () => problem(429, "rate_limited"),
    });
    // A refused beacon changes nothing on the page.
    expect(await screen.findByRole("heading", { level: 1, name: "מיזוג השרון" })).toBeInTheDocument();
    await waitFor(() => expect(views(first)).toHaveLength(1));
    expect(new URL(views(first)[0]!.url).search).toBe("?event=view");
    expect(views(first)[0]!.headers.get("content-type")).toBeNull();
    cleanup();

    // The same session opening the page again sends nothing.
    const again = renderPage("/p/mizug-hasharon", { [`GET ${path}`]: business, [`GET ${path}/reviews`]: noReviews });
    expect(await screen.findByRole("heading", { level: 1, name: "מיזוג השרון" })).toBeInTheDocument();
    expect(views(again)).toHaveLength(0);
  });

  it("does not count a page that is not published", async () => {
    const stub = renderPage("/p/mizug-hasharon", { [`GET ${path}`]: problem(404, "business.not_found") });
    expect(await screen.findByRole("heading", { name: "העסק לא נמצא" })).toBeInTheDocument();
    expect(stub.requests.filter((r) => r.method === "POST")).toHaveLength(0);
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
    expect(screen.getByRole("heading", { name: "לא הצלחנו לטעון את העמוד" })).toBeInTheDocument();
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
