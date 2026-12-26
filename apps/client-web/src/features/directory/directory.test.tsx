import type { Schemas } from "@promarket/api-client";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, json, problem } from "../../test/api";
import { signedOutAuth } from "../../test/auth";
import { screenWidth } from "../../test/screens";
import { countText } from "./ResultsPage";
import { priceFromText, priceSummaryLine, ratingText, responseText, resultsTitle, searchPath } from "./directory";
import { chooseOption } from "../../test/select";

const airConditioning = {
  id: "00000000-0000-7000-8000-00000000c001",
  slug: "mizug-avir",
  name: "מיזוג אוויר",
  licensed: false,
};
const plumbing = { id: "00000000-0000-7000-8000-00000000c002", slug: "instalator", name: "אינסטלציה", licensed: false };
const raanana = { id: "00000000-0000-7000-8000-00000000d001", slug: "raanana", name: "רעננה", area: "sharon" };
const herzliya = { id: "00000000-0000-7000-8000-00000000d004", slug: "herzliya", name: "הרצליה", area: "sharon" };

const reference = {
  "GET /api/v1/public/trades": { items: [airConditioning, plumbing] },
  "GET /api/v1/public/cities": { items: [raanana, herzliya] },
  "GET /api/v1/public/directory/counts": {
    items: [
      { trade: "mizug-avir", city: "raanana", businesses: 2 },
      { trade: "mizug-avir", city: "herzliya", businesses: 1 },
    ],
  },
};

function entry(
  slug: string,
  displayName: string,
  more: Partial<Schemas["DirectoryEntry"]> = {},
): Schemas["DirectoryEntry"] {
  return {
    slug,
    displayName,
    summary: "מתקינים ומתקנים מזגנים בשרון",
    coverUrl: null,
    ratingAverage: null,
    ratingCount: 0,
    yearsInBusiness: 12,
    verified: true,
    priceFromIls: 250,
    responseMinutes: null,
    trades: [airConditioning],
    cities: [raanana, herzliya],
    emergency: false,
    openNow: null,
    ...more,
  };
}

function renderAt(url: string, api: Record<string, unknown>) {
  const stub = apiStub({ ...reference, ...api });
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  render(
    <div dir="rtl">
      <App router={router} auth={signedOutAuth()} apiUrl="https://api.test" fetch={stub.fetch} />
    </div>,
  );
  return { stub, router };
}

const directoryCalls = (requests: Request[]) =>
  requests.filter((r) => new URL(r.url).pathname === "/api/v1/public/directory").map((r) => new URL(r.url).search);

let restoreWidth: (() => void) | null = null;
afterEach(() => {
  restoreWidth?.();
  restoreWidth = null;
});

describe("the search home / (M-3)", () => {
  it.each([360, 1280])("lets a visitor who is not signed in search by trade and city, at %i px", async (width) => {
    restoreWidth = screenWidth(width);
    const { router, stub } = renderAt("/", {
      "GET /api/v1/public/directory": {
        trade: airConditioning,
        city: raanana,
        items: [entry("mizug-alon", "מיזוג אלון")],
        nextCursor: null,
      },
    });

    expect(
      await screen.findByRole("heading", { level: 1, name: "ספרו מה קרה בבית. נמצא מי שיתקן." }),
    ).toBeInTheDocument();
    // The trades as tiles with their counts, and the cities as links.
    const trades = await screen.findByRole("region", { name: "תחומים באזור השרון" });
    expect(await within(trades).findByRole("link", { name: /מיזוג אוויר.*3 בעלי מקצוע/ })).toHaveAttribute(
      "href",
      "/mizug-avir",
    );
    expect(within(trades).getByRole("link", { name: /אינסטלציה.*בקרוב/ })).toBeInTheDocument();
    expect(
      within(await screen.findByRole("region", { name: "ערים" })).getByRole("link", { name: "הרצליה" }),
    ).toHaveAttribute("href", "/search?city=herzliya");
    expect(screen.getByRole("link", { name: "כניסה" })).toBeInTheDocument();

    const user = userEvent.setup();
    const form = screen.getByRole("search", { name: "חיפוש בעל מקצוע" });
    await chooseOption(user, await within(form).findByRole("combobox", { name: "תחום" }), "mizug-avir");
    await chooseOption(user, within(form).getByRole("combobox", { name: "עיר" }), "raanana");
    await user.type(within(form).getByRole("searchbox", { name: "חיפוש חופשי" }), "מזגן");
    await user.click(within(form).getByRole("button", { name: "חיפוש" }));

    expect(router.state.location.pathname).toBe("/mizug-avir/raanana");
    expect(router.state.location.search).toBe(`?q=${encodeURIComponent("מזגן")}`);
    expect(await screen.findByRole("heading", { level: 1, name: "מיזוג אוויר ברעננה" })).toBeInTheDocument();
    expect(directoryCalls(stub.requests)).toEqual([
      `?trade=mizug-avir&city=raanana&q=${encodeURIComponent("מזגן")}&limit=20`,
    ]);
    // Public reads only, without a token.
    expect(stub.requests.every((r) => !r.headers.has("Authorization"))).toBe(true);
  });
});

describe("what happened? on the home page (design direction A)", () => {
  it.each([360, 1280])(
    "reads the problem, shows three matching pros with why, and fills the contact form, at %i px",
    async (width) => {
      restoreWidth = screenWidth(width);
      sessionStorage.clear();
      localStorage.clear();
      const { router, stub } = renderAt("/", {
        "GET /api/v1/public/directory": {
          trade: airConditioning,
          city: raanana,
          items: [
            entry("mizug-alon", "מיזוג אלון", { responseMinutes: 18, ratingAverage: 4.9, ratingCount: 12 }),
            entry("kor-plus", "קור פלוס"),
            entry("ron-aircon", "רון מזגנים"),
            entry("fourth", "רביעי"),
          ],
          nextCursor: null,
        },
      });

      const user = userEvent.setup();
      await user.type(await screen.findByRole("textbox", { name: "מה קרה?" }), "המזגן בסלון מטפטף מים, דחוף");
      await user.click(screen.getByRole("button", { name: "מצאו לי בעל מקצוע" }));

      expect(await screen.findByRole("heading", { level: 2, name: "נשמע שצריך טכנאי מיזוג אוויר" })).toHaveFocus();
      expect(screen.getByText("דחוף, היום")).toBeInTheDocument();
      await user.click(within(screen.getByRole("group", { name: "איפה?" })).getByRole("button", { name: "רעננה" }));

      const pros = await screen.findByRole("list", { name: "בעלי מקצוע במיזוג אוויר ברעננה" });
      expect(within(pros).getAllByRole("listitem")).toHaveLength(3);
      expect(within(pros).getByText("משיבים תוך כ־20 דקות · דירוג 4.9 מ־12 ביקורות")).toBeInTheDocument();
      expect(directoryCalls(stub.requests)).toContain("?trade=mizug-avir&city=raanana&limit=20");
      expect(localStorage.getItem("promarket.home-city")).toBe("raanana");

      await user.click(within(pros).getByRole("button", { name: "פנייה למיזוג אלון" }));
      expect(router.state.location.pathname).toBe("/p/mizug-alon/contact");
      expect(JSON.parse(sessionStorage.getItem("promarket.inquiry-draft.mizug-alon") ?? "{}")).toEqual({
        tradeId: airConditioning.id,
        cityId: raanana.id,
        description: "המזגן בסלון מטפטף מים, דחוף",
        urgency: "today",
      });
    },
  );

  it("asks for a trade when the words point to none, and asks for a sentence when empty", async () => {
    renderAt("/", {});
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "מצאו לי בעל מקצוע" }));
    expect(await screen.findByText("ספרו לנו במשפט אחד מה קרה.")).toBeInTheDocument();

    await user.type(screen.getByRole("textbox", { name: "מה קרה?" }), "משהו מוזר קורה בבית");
    await user.click(screen.getByRole("button", { name: "מצאו לי בעל מקצוע" }));
    expect(
      await screen.findByRole("heading", { level: 2, name: "לא בטוחים איזה תחום. בחרו אחד:" }),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("group", { name: "תחום" })).getByRole("button", { name: "אינסטלציה" }),
    ).toBeInTheDocument();
  });
});

describe("the trade and city list /<trade>/<city> (M-3)", () => {
  it.each([360, 1280])("shows ranked cards that link to the business page, and loads more, at %i px", async (width) => {
    restoreWidth = screenWidth(width);
    const { stub } = renderAt("/mizug-avir/raanana", {
      "GET /api/v1/public/directory": (request: Request) =>
        new URL(request.url).searchParams.get("cursor") === "c2"
          ? json({ trade: airConditioning, city: raanana, items: [entry("kor-barak", "קור ברק")], nextCursor: null })
          : json({
              trade: airConditioning,
              city: raanana,
              items: [
                entry("mizug-alon", "מיזוג אלון", {
                  coverUrl: "https://media.test/1.webp?signed",
                  ratingAverage: 4.8,
                  ratingCount: 23,
                }),
                entry("barak", "ברק שירותים", {
                  verified: true,
                  summary: null,
                  priceFromIls: null,
                  yearsInBusiness: null,
                }),
              ],
              nextCursor: "c2",
            }),
    });

    expect(await screen.findByRole("heading", { level: 1, name: "מיזוג אוויר ברעננה" })).toBeInTheDocument();
    expect(document.title).toBe("מיזוג אוויר ברעננה | ProMarket");
    const list = screen.getByRole("list", { name: "בעלי מקצוע" });
    const cards = within(list).getAllByRole("article");
    expect(cards).toHaveLength(2);

    const first = within(cards[0]!);
    expect(first.getByRole("link", { name: "מיזוג אלון" })).toHaveAttribute("href", "/p/mizug-alon");
    expect(first.getByText("מאומת")).toBeInTheDocument();
    expect(first.getByText("4.8 (23 ביקורות)")).toBeInTheDocument();
    expect(first.getByText("12 שנים בתחום")).toBeInTheDocument();
    expect(first.getByText("רעננה, הרצליה")).toBeInTheDocument();
    expect(first.getByText(/החל מ־.*250/)).toBeInTheDocument();
    expect(within(cards[1]!).getByText("אין עדיין ביקורות")).toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole("button", { name: "עוד בעלי מקצוע" }));
    expect(await within(list).findByRole("link", { name: "קור ברק" })).toHaveAttribute("href", "/p/kor-barak");
    expect(screen.queryByRole("button", { name: "עוד בעלי מקצוע" })).not.toBeInTheDocument();
    expect(directoryCalls(stub.requests)).toEqual([
      "?trade=mizug-avir&city=raanana&limit=20",
      "?trade=mizug-avir&city=raanana&cursor=c2&limit=20",
    ]);
  });

  it("sorts through the address and the API", async () => {
    const { router, stub } = renderAt("/mizug-avir/raanana", {
      "GET /api/v1/public/directory": {
        trade: airConditioning,
        city: raanana,
        items: [entry("mizug-alon", "מיזוג אלון")],
        nextCursor: null,
      },
    });

    await screen.findAllByRole("article");
    const sort = screen.getByRole("combobox", { name: "מיון" });
    const user = userEvent.setup();
    await user.click(sort);
    expect(
      within(await screen.findByRole("listbox"))
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["מומלצים", "דירוג גבוה", "הכי הרבה ביקורות", "מענה מהיר"]);
    await user.click(screen.getByRole("option", { name: "מענה מהיר" }));
    expect(router.state.location.search).toBe("?sort=reply");
    await waitFor(() =>
      expect(directoryCalls(stub.requests).at(-1)).toBe("?trade=mizug-avir&city=raanana&sort=reply&limit=20"),
    );
  });

  it("shows how many were found", () => {
    expect(countText(1, false)).toBe("נמצא בעל מקצוע אחד");
    expect(countText(7, false)).toBe("נמצאו 7 בעלי מקצוע");
    expect(countText(20, true)).toBe("מוצגים 20 בעלי מקצוע");
  });

  it("switches between cards and a list and remembers the choice", async () => {
    window.localStorage.removeItem("promarket.directory.view");
    renderAt("/mizug-avir/raanana", {
      "GET /api/v1/public/directory": {
        trade: airConditioning,
        city: raanana,
        items: [entry("mizug-alon", "מיזוג אלון")],
        nextCursor: null,
      },
    });
    const user = userEvent.setup();
    const [card] = await screen.findAllByRole("article");
    // A computer starts with cards.
    expect(card).toHaveAttribute("data-layout", "grid");
    const view = screen.getByRole("group", { name: "תצוגה" });
    await user.click(within(view).getByRole("button", { name: "רשימה" }));
    expect(screen.getAllByRole("article")[0]).toHaveAttribute("data-layout", "list");
    expect(window.localStorage.getItem("promarket.directory.view")).toBe("list");
    window.localStorage.removeItem("promarket.directory.view");
  });

  it("starts with a list on a phone, and with the back arrow to the home page", async () => {
    restoreWidth = screenWidth(360);
    window.localStorage.removeItem("promarket.directory.view");
    const { router } = renderAt("/mizug-avir/raanana", {
      "GET /api/v1/public/directory": {
        trade: airConditioning,
        city: raanana,
        items: [entry("mizug-alon", "מיזוג אלון")],
        nextCursor: null,
      },
    });
    expect((await screen.findAllByRole("article"))[0]).toHaveAttribute("data-layout", "list");
    // Opened directly: no earlier page, so the arrow goes to the home page.
    await userEvent.setup().click(screen.getByRole("button", { name: "חזרה" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  });

  it("filters by rating at once", async () => {
    const { router, stub } = renderAt("/mizug-avir", {
      "GET /api/v1/public/directory": {
        trade: airConditioning,
        city: null,
        items: [entry("mizug-alon", "מיזוג אלון")],
        nextCursor: null,
      },
    });

    expect(await screen.findByRole("heading", { level: 1, name: "מיזוג אוויר באזור השרון" })).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("switch", { name: "דירוג 4 ומעלה בלבד" }));
    expect(router.state.location.search).toBe("?minRating=4");
    await screen.findAllByRole("article");
    expect(directoryCalls(stub.requests).at(-1)).toBe("?trade=mizug-avir&minRating=4&limit=20");
  });

  it("filters by open now and by emergency service with two chips, and keeps both in the address", async () => {
    const { router, stub } = renderAt("/mizug-avir/raanana", {
      "GET /api/v1/public/directory": {
        trade: airConditioning,
        city: raanana,
        items: [entry("mizug-alon", "מיזוג אלון")],
        nextCursor: null,
      },
    });
    await screen.findAllByRole("article");
    const open = screen.getByRole("button", { name: "פתוח עכשיו" });
    const emergency = screen.getByRole("button", { name: "שירות חירום 24/7" });
    expect(open).toHaveAttribute("aria-pressed", "false");
    expect(emergency).toHaveAttribute("aria-pressed", "false");

    const user = userEvent.setup();
    await user.click(open);
    expect(router.state.location.search).toBe("?openNow=1");
    expect(await screen.findByRole("button", { name: "פתוח עכשיו" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "שירות חירום 24/7" }));
    expect(router.state.location.search).toBe("?openNow=1&emergency=1");
    await screen.findAllByRole("article");
    expect(directoryCalls(stub.requests).at(-1)).toBe(
      "?trade=mizug-avir&city=raanana&openNow=true&emergency=true&limit=20",
    );

    // Pressing a pressed chip turns it off again.
    await user.click(await screen.findByRole("button", { name: "פתוח עכשיו" }));
    expect(router.state.location.search).toBe("?emergency=1");
  });

  it("starts from the chips in the address and shows the open, closed and emergency badges on the cards", async () => {
    renderAt("/mizug-avir/raanana?openNow=1", {
      "GET /api/v1/public/directory": {
        trade: airConditioning,
        city: raanana,
        items: [
          entry("mizug-alon", "מיזוג אלון", { openNow: true }),
          entry("kor-barak", "קור ברק", { openNow: false, emergency: true }),
          entry("no-hours", "בלי שעות"),
        ],
        nextCursor: null,
      },
    });
    const cards = within(await screen.findByRole("list", { name: "בעלי מקצוע" })).getAllByRole("article");
    expect(screen.getByRole("button", { name: "פתוח עכשיו" })).toHaveAttribute("aria-pressed", "true");
    expect(within(cards[0]!).getByText("פתוח עכשיו")).toBeInTheDocument();
    expect(within(cards[1]!).getByText("סגור כרגע")).toBeInTheDocument();
    expect(within(cards[1]!).getByText("שירות חירום 24/7")).toBeInTheDocument();
    expect(within(cards[2]!).queryByText("פתוח עכשיו")).not.toBeInTheDocument();
    expect(within(cards[2]!).queryByText("סגור כרגע")).not.toBeInTheDocument();
  });

  it("says so when nothing matches", async () => {
    renderAt("/instalator/herzliya", {
      "GET /api/v1/public/directory": { trade: plumbing, city: herzliya, items: [], nextCursor: null },
    });

    expect(await screen.findByText("אין תוצאות לחיפוש הזה")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "חיפוש חדש" })).toHaveAttribute("href", "/");
  });

  it("shows not found for an unknown trade or city", async () => {
    renderAt("/no-such-trade/raanana", { "GET /api/v1/public/directory": problem(404, "trade.not_found") });
    expect(await screen.findByRole("heading", { level: 1, name: "הדף לא נמצא" })).toBeInTheDocument();
  });

  it("offers a retry when the directory cannot be read", async () => {
    let calls = 0;
    renderAt("/mizug-avir/raanana", {
      "GET /api/v1/public/directory": () => {
        calls += 1;
        return calls <= 2
          ? problem(503, "service.unavailable")
          : json({
              trade: airConditioning,
              city: raanana,
              items: [entry("mizug-alon", "מיזוג אלון")],
              nextCursor: null,
            });
      },
    });

    expect(await screen.findByText("התוצאות לא נטענו", {}, { timeout: 4000 })).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "נסו שוב" }));
    expect(await screen.findByRole("link", { name: "מיזוג אלון" })).toBeInTheDocument();
  });

  it("shows not found for a malformed slug without calling the API", async () => {
    const { stub } = renderAt("/Mizug_Avir", {});
    expect(await screen.findByRole("heading", { level: 1, name: "הדף לא נמצא" })).toBeInTheDocument();
    expect(directoryCalls(stub.requests)).toEqual([]);
  });
});

describe("directory helpers", () => {
  it("builds shareable addresses", () => {
    expect(searchPath({ trade: "mizug-avir", city: "raanana", q: " מזגן ", minRating: null })).toBe(
      `/mizug-avir/raanana?q=${encodeURIComponent("מזגן")}`,
    );
    expect(searchPath({ trade: "mizug-avir", city: "", q: "", minRating: 4 })).toBe("/mizug-avir?minRating=4");
    expect(searchPath({ trade: "", city: "herzliya", q: "", minRating: null })).toBe("/search?city=herzliya");
    expect(searchPath({ trade: "", city: "", q: "", minRating: null })).toBe("/search");
  });

  it("writes titles, ratings and prices in Hebrew", () => {
    expect(resultsTitle(airConditioning, raanana)).toBe("מיזוג אוויר ברעננה");
    expect(resultsTitle(null, herzliya)).toBe("בעלי מקצוע בהרצליה");
    expect(resultsTitle(plumbing, null)).toBe("אינסטלציה באזור השרון");
    expect(ratingText({ ratingAverage: 5, ratingCount: 1 })).toBe("5.0 (ביקורת אחת)");
    expect(ratingText({ ratingAverage: null, ratingCount: 0 })).toBeNull();
    expect(responseText(null)).toBeNull();
    expect(responseText(12)).toBe("משיבים תוך כ־15 דקות");
    expect(responseText(130)).toBe("משיבים תוך כ־2 שעות");
    expect(priceFromText(null)).toBeNull();
  });

  it("sums up the starting prices of a list only with three or more (MKT-1)", () => {
    const at = (...prices: (number | null)[]) => prices.map((p, i) => entry(`b${i}`, `עסק ${i}`, { priceFromIls: p }));
    expect(priceSummaryLine(airConditioning, raanana, at(300, null, 250))).toBeNull();
    expect(priceSummaryLine(null, raanana, at(300, 250, 400))).toBeNull();
    expect(priceSummaryLine(airConditioning, raanana, at(400, 250, 1500))).toBe(
      "כמה עולה מיזוג אוויר ברעננה? לפי המחירונים של 3 בעלי מקצוע כאן, מחיר ההתחלה הוא בין 250\u00a0₪ ל־1,500\u00a0₪, ובדרך כלל סביב 400\u00a0₪.",
    );
    expect(priceSummaryLine(plumbing, null, at(200, 300, 400, 500))).toContain("אינסטלציה באזור השרון");
  });
});

describe("the price line on a list (MKT-1)", () => {
  const three = {
    trade: airConditioning,
    city: raanana,
    items: [
      entry("a1", "עסק א", { priceFromIls: 250 }),
      entry("a2", "עסק ב", { priceFromIls: 300 }),
      entry("a3", "עסק ג", { priceFromIls: 450 }),
    ],
    nextCursor: null,
  };

  it("tells how much the trade costs in the city", async () => {
    renderAt("/mizug-avir/raanana", { "GET /api/v1/public/directory": three });
    expect(await screen.findByText(/^כמה עולה מיזוג אוויר ברעננה\?/)).toBeInTheDocument();
  });

  it("leaves it out for a free-text search", async () => {
    renderAt(`/mizug-avir/raanana?q=${encodeURIComponent("מזגן")}`, { "GET /api/v1/public/directory": three });
    expect(await screen.findByRole("link", { name: "עסק א" })).toBeInTheDocument();
    expect(screen.queryByText(/כמה עולה/)).not.toBeInTheDocument();
  });
});
