import type { Schemas } from "@promarket/api-client";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, json, problem, sampleMe } from "../../test/api";
import { signedInAuth } from "../../test/auth";
import { screenWidth } from "../../test/screens";
import { onboardingSteps, priceText } from "./businessPage";

const studio = sampleMe.memberships[0]!;
const organizationId = studio.organization.id;
const base = `/api/v1/organizations/${organizationId}`;
const owner = {
  ...sampleMe,
  memberships: [{ ...studio, permissions: [...studio.permissions, "marketplace.page.edit"] }],
};

const trades: Schemas["Trade"][] = [
  { id: "00000000-0000-7000-8000-00000000c001", slug: "mizug-avir", name: "מיזוג אוויר", licensed: false },
  { id: "00000000-0000-7000-8000-00000000c003", slug: "chashmal", name: "חשמל", licensed: true },
];
const cities: Schemas["City"][] = [
  { id: "00000000-0000-7000-8000-00000000d001", slug: "raanana", name: "רעננה", area: "sharon" },
  { id: "00000000-0000-7000-8000-00000000d002", slug: "kfar-saba", name: "כפר סבא", area: "sharon" },
];

const emptyPage: Schemas["BusinessPage"] = {
  slug: "neshima",
  displayName: "נשימה מיזוג אוויר",
  about: null,
  yearsInBusiness: null,
  verificationStatus: "pending",
  listing: { listed: false, missing: ["verification", "trade", "city", "picture"] },
  trades: [],
  cities: [],
  priceLines: [],
  pictureCount: 0,
  version: "0",
  published: true,
  pausedAt: null,
};

const fullPage: Schemas["BusinessPage"] = {
  ...emptyPage,
  about: "מתקינים ומתקנים מזגנים בשרון",
  yearsInBusiness: 12,
  verificationStatus: "approved",
  listing: { listed: true, missing: [] },
  trades: [trades[0]!],
  cities: [cities[0]!],
  priceLines: [
    { id: "0199e5a1-0000-7000-8000-000000000e01", label: "ביקור טכנאי", priceFromIls: 250, priceToIls: null },
  ],
  pictureCount: 1,
  version: "3",
};

const picture: Schemas["BusinessPicture"] = {
  mediaId: "0199e5a1-0000-7000-8000-000000000f01",
  url: "https://media.test/large.webp",
  smallUrl: "https://media.test/small.webp",
  caption: "מזגן בסלון",
  width: 1600,
  height: 1200,
};
const picture2: Schemas["BusinessPicture"] = {
  ...picture,
  mediaId: "0199e5a1-0000-7000-8000-000000000f02",
  caption: null,
};

const verification: Schemas["BusinessVerification"] = {
  status: "pending",
  submittedAt: null,
  decidedAt: null,
  note: null,
  registrationNumberMasked: null,
  licenceNumberMasked: null,
  licenceRequired: false,
} as Schemas["BusinessVerification"];

const reference = {
  "GET /api/v1/public/trades": { items: trades },
  "GET /api/v1/public/cities": { items: cities },
  [`GET ${base}/business/verification`]: verification,
  [`GET ${base}`]: { id: organizationId, displayName: emptyPage.displayName, version: "5" },
};

let restore: (() => void) | undefined;
afterEach(() => restore?.());

function renderAt(url: string, routesForApi: Record<string, unknown>, width = 1280, me: unknown = owner) {
  restore = screenWidth(width);
  const api = apiStub({ "POST /api/v1/session": me, ...reference, ...routesForApi });
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  render(<App router={router} auth={signedInAuth()} apiUrl="https://api.test" fetch={api.fetch} />);
  return { api, router };
}

function bodyOf(api: ReturnType<typeof apiStub>, method: string, path: string) {
  const index = api.requests.findIndex((r) => r.method === method && new URL(r.url).pathname === path);
  return index < 0 ? undefined : api.bodies[index];
}

describe("the business page editor (M-2 console)", () => {
  it.each([360, 1280])(
    "explains why a new page is not listed, with links to verification and plans, at %i px",
    async (width) => {
      renderAt(
        "/o/neshima/business",
        {
          [`GET ${base}/business/page`]: {
            ...emptyPage,
            listing: { listed: false, missing: ["verification", "subscription", "trade", "city", "picture"] },
          },
          [`GET ${base}/business/pictures`]: { items: [], maxPictures: 12 },
        },
        width,
      );

      const status = await screen.findByRole("region", { name: "מצב העמוד" });
      expect(within(status).getByText("עוד לא בחיפוש")).toBeInTheDocument();
      const gaps = within(status).getByRole("list", { name: "מה חסר כדי להופיע בחיפוש" });
      expect(within(gaps).getByText("העסק עוד לא אומת")).toBeInTheDocument();
      expect(within(gaps).getByRole("link", { name: "לאימות העסק" })).toHaveAttribute(
        "href",
        "/o/neshima/verification",
      );
      expect(within(gaps).getByRole("link", { name: "לתוכניות ולמנוי" })).toHaveAttribute("href", "/o/neshima/plans");
      expect(within(gaps).getByRole("link", { name: "להעלאת תמונות" })).toHaveAttribute(
        "href",
        "/o/neshima/business#pictures",
      );
      expect(screen.getByRole("link", { name: "למדריך ההקמה" })).toHaveAttribute("href", "/o/neshima/start");
      expect(await screen.findByText("עוד אין תמונות")).toBeInTheDocument();
      expect(screen.getByRole("figure", { name: "תצוגה מקדימה של העמוד הציבורי" })).toHaveTextContent(
        "נשימה מיזוג אוויר",
      );
    },
    20_000,
  );

  it("saves the about text and years with If-Match and keeps the price lines", async () => {
    const { api } = renderAt("/o/neshima/business", {
      [`GET ${base}/business/page`]: fullPage,
      [`GET ${base}/business/pictures`]: { items: [picture], maxPictures: 12 },
      [`PUT ${base}/business/page`]: { ...fullPage, about: "מזגנים בכל השרון", yearsInBusiness: 15, version: "4" },
    });

    const details = await screen.findByRole("region", { name: "פרטי העסק" });
    const about = within(details).getByRole("textbox", { name: /על העסק/ });
    await userEvent.clear(about);
    await userEvent.type(about, "מזגנים בכל השרון");
    const years = within(details).getByRole("textbox", { name: /שנות ניסיון/ });
    await userEvent.clear(years);
    await userEvent.type(years, "15");
    await userEvent.click(within(details).getByRole("button", { name: "שמירת הפרטים" }));

    await waitFor(() => expect(bodyOf(api, "PUT", `${base}/business/page`)).toBeDefined());
    const put = api.requests.find((r) => r.method === "PUT" && r.url.endsWith("/business/page"))!;
    expect(put.headers.get("If-Match")).toBe("3");
    expect(bodyOf(api, "PUT", `${base}/business/page`)).toEqual({
      about: "מזגנים בכל השרון",
      yearsInBusiness: 15,
      priceLines: [{ label: "ביקור טכנאי", priceFromIls: 250, priceToIls: null }],
    });
  });

  it("checks years in business before sending", async () => {
    const { api } = renderAt("/o/neshima/business", {
      [`GET ${base}/business/page`]: fullPage,
      [`GET ${base}/business/pictures`]: { items: [], maxPictures: 12 },
    });
    const details = await screen.findByRole("region", { name: "פרטי העסק" });
    const years = within(details).getByRole("textbox", { name: /שנות ניסיון/ });
    await userEvent.clear(years);
    await userEvent.type(years, "99");
    await userEvent.click(within(details).getByRole("button", { name: "שמירת הפרטים" }));
    expect(within(details).getByText("מספר שלם בין 0 ל־80")).toBeInTheDocument();
    expect(api.requests.some((r) => r.method === "PUT")).toBe(false);
  });

  it("sets trades and cities", async () => {
    const { api } = renderAt("/o/neshima/business", {
      [`GET ${base}/business/page`]: emptyPage,
      [`GET ${base}/business/pictures`]: { items: [], maxPictures: 12 },
      [`PUT ${base}/business/trades`]: { ...emptyPage, trades: [trades[1]!] },
      [`PUT ${base}/business/cities`]: { ...emptyPage, trades: [trades[1]!], cities: [cities[1]!] },
    });
    const areas = await screen.findByRole("region", { name: "תחומים וערים" });
    await userEvent.click(within(areas).getByRole("button", { name: "שמירת התחומים והערים" }));
    expect(within(areas).getByText("בחרו לפחות תחום אחד.")).toBeInTheDocument();

    await userEvent.click(within(areas).getByRole("checkbox", { name: "חשמל (דורש רישיון)" }));
    await userEvent.click(within(areas).getByRole("checkbox", { name: "כפר סבא" }));
    await userEvent.click(within(areas).getByRole("button", { name: "שמירת התחומים והערים" }));

    await waitFor(() => expect(bodyOf(api, "PUT", `${base}/business/cities`)).toBeDefined());
    expect(bodyOf(api, "PUT", `${base}/business/trades`)).toEqual({ tradeIds: [trades[1]!.id] });
    expect(bodyOf(api, "PUT", `${base}/business/cities`)).toEqual({ cityIds: [cities[1]!.id] });
  });

  it("adds, reorders and removes price lines, in whole shekels", async () => {
    const { api } = renderAt("/o/neshima/business", {
      [`GET ${base}/business/page`]: fullPage,
      [`GET ${base}/business/pictures`]: { items: [], maxPictures: 12 },
      [`PUT ${base}/business/page`]: (request: Request) =>
        request.json().then((body: Schemas["UpdateBusinessPageRequest"]) =>
          json({
            ...fullPage,
            version: "4",
            priceLines: (body.priceLines ?? []).map((line, i) => ({
              ...line,
              id: `0199e5a1-0000-7000-8000-00000000e10${i}`,
            })),
          }),
        ),
    });
    const prices = await screen.findByRole("region", { name: "מחירון" });
    await userEvent.click(within(prices).getByRole("button", { name: "הוספת שורת מחיר" }));
    const rows = within(prices).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    await userEvent.type(within(rows[1]!).getByRole("textbox", { name: /מה כלול/ }), "התקנת מזגן");
    await userEvent.type(within(rows[1]!).getByRole("textbox", { name: /מ־/ }), "900");
    await userEvent.type(within(rows[1]!).getByRole("textbox", { name: /עד/ }), "500");
    await userEvent.click(within(prices).getByRole("button", { name: "שמירת המחירון" }));
    expect(within(prices).getByText("גבוה מהמחיר ההתחלתי")).toBeInTheDocument();

    const to = within(rows[1]!).getByRole("textbox", { name: /עד/ });
    await userEvent.clear(to);
    await userEvent.type(to, "1,500");
    await userEvent.click(within(prices).getByRole("button", { name: "העברת התקנת מזגן למעלה" }));
    await userEvent.click(within(prices).getByRole("button", { name: "שמירת המחירון" }));

    await waitFor(() => expect(bodyOf(api, "PUT", `${base}/business/page`)).toBeDefined());
    expect(bodyOf(api, "PUT", `${base}/business/page`)).toEqual({
      about: fullPage.about,
      yearsInBusiness: 12,
      priceLines: [
        { label: "התקנת מזגן", priceFromIls: 900, priceToIls: 1500 },
        { label: "ביקור טכנאי", priceFromIls: 250, priceToIls: null },
      ],
    });
  });

  it("reorders pictures, edits captions and deletes one after confirming", async () => {
    let removed = false;
    const { api } = renderAt("/o/neshima/business", {
      [`GET ${base}/business/page`]: fullPage,
      [`GET ${base}/business/pictures`]: () =>
        json({ items: removed ? [picture2] : [picture, picture2], maxPictures: 12 }),
      [`PUT ${base}/business/pictures`]: { items: [picture2, picture], maxPictures: 12 },
      [`DELETE ${base}/business/pictures/${picture.mediaId}`]: () => {
        removed = true;
        return new Response(null, { status: 204 });
      },
    });
    const section = await screen.findByRole("region", { name: "תמונות עבודה" });
    const list = await within(section).findByRole("list", { name: "התמונות לפי הסדר" });
    await userEvent.click(within(list).getByRole("button", { name: "העברת תמונה 2 קדימה" }));
    await userEvent.type(within(list).getByRole("textbox", { name: "כיתוב לתמונה 1" }), "לפני");
    await userEvent.click(within(section).getByRole("button", { name: "שמירת הסדר והכיתובים" }));
    await waitFor(() => expect(bodyOf(api, "PUT", `${base}/business/pictures`)).toBeDefined());
    expect(bodyOf(api, "PUT", `${base}/business/pictures`)).toEqual({
      pictures: [
        { mediaId: picture2.mediaId, caption: "לפני" },
        { mediaId: picture.mediaId, caption: "מזגן בסלון" },
      ],
    });

    await userEvent.click(await within(section).findByRole("button", { name: "מחיקת תמונה 2" }));
    const dialog = await screen.findByRole("dialog", { name: "למחוק את התמונה?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "מחיקה" }));
    await waitFor(() =>
      expect(api.requests.some((r) => r.method === "DELETE" && r.url.endsWith(picture.mediaId))).toBe(true),
    );
  });

  it("uploads a picture of work through the media module", async () => {
    const storage = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", storage);
    const { api } = renderAt("/o/neshima/business", {
      [`GET ${base}/business/page`]: emptyPage,
      [`GET ${base}/business/pictures`]: { items: [], maxPictures: 12 },
      [`POST ${base}/media/uploads`]: json(
        {
          mediaId: picture.mediaId,
          uploadForm: { url: "https://storage.test/upload", fields: { key: "incoming/x" } },
          maxBytes: 8388608,
          contentType: "image/png",
          expiresAt: "2026-12-24T10:00:00Z",
        },
        201,
      ),
      [`POST ${base}/media/uploads/${picture.mediaId}/finalize`]: {
        id: picture.mediaId,
        purpose: "business_picture",
        ownerId: organizationId,
        url: picture.url,
        smallUrl: picture.smallUrl,
        width: 1600,
        height: 1200,
      },
    });
    const input = await screen.findByTestId("business-pictures-input");
    await userEvent.upload(input, new File(["png"], "work.png", { type: "image/png" }));
    await waitFor(() => expect(bodyOf(api, "POST", `${base}/media/uploads`)).toBeDefined());
    expect(bodyOf(api, "POST", `${base}/media/uploads`)).toEqual({
      purpose: "business_picture",
      ownerId: organizationId,
      contentType: "image/png",
      bytes: 3,
    });
    await waitFor(() => expect(api.requests.some((r) => r.url.endsWith("/finalize"))).toBe(true));
    expect(storage).toHaveBeenCalledWith("https://storage.test/upload", expect.objectContaining({ method: "POST" }));
    vi.unstubAllGlobals();
  });

  it("says in Hebrew that an empty file is empty", async () => {
    renderAt("/o/neshima/business", {
      [`GET ${base}/business/page`]: emptyPage,
      [`GET ${base}/business/pictures`]: { items: [], maxPictures: 12 },
      [`POST ${base}/media/uploads`]: problem(400, "media.empty"),
    });
    const input = await screen.findByTestId("business-pictures-input");
    await userEvent.upload(input, new File([], "empty.png", { type: "image/png" }));
    expect(await screen.findByText("הקובץ ריק. בחרו תמונה אחרת.")).toBeInTheDocument();
  });

  it("hides a listed page and shows it is hidden", async () => {
    const { api } = renderAt("/o/neshima/business", {
      [`GET ${base}/business/page`]: fullPage,
      [`GET ${base}/business/pictures`]: { items: [picture], maxPictures: 12 },
      [`PUT ${base}/business/publication`]: {
        ...fullPage,
        published: false,
        listing: { listed: false, missing: ["published"] },
      },
    });
    const status = await screen.findByRole("region", { name: "מצב העמוד" });
    expect(within(status).getByText("מופיע בחיפוש")).toBeInTheDocument();
    await userEvent.click(within(status).getByRole("switch", { name: "העמוד מפורסם" }));
    expect(await within(status).findByText("מוסתר")).toBeInTheDocument();
    expect(within(status).getByText("העמוד מוסתר")).toBeInTheDocument();
    expect(bodyOf(api, "PUT", `${base}/business/publication`)).toEqual({ published: false });
  });

  it("shows an error when the page cannot be read", async () => {
    renderAt("/o/neshima/business", { [`GET ${base}/business/page`]: problem(500, "server.error") });
    expect(await screen.findByText("לא הצלחנו לטעון את דף העסק. נסו שוב.", {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it("is the owner's: staff without the permission get an explanation", async () => {
    renderAt("/o/neshima/business", {}, 1280, sampleMe);
    expect(await screen.findByRole("heading", { name: "רק בעלי העסק עורכים את דף העסק" })).toBeInTheDocument();
  });
});

describe("onboarding (M-2 console)", () => {
  it.each([360, 1280])(
    "walks a new professional from details to trades and cities, at %i px",
    async (width) => {
      const saved = { ...emptyPage, about: "מתקינים מזגנים", version: "1" };
      const { router } = renderAt(
        "/o/neshima/start",
        {
          [`GET ${base}/business/page`]: emptyPage,
          [`GET ${base}/business/pictures`]: { items: [], maxPictures: 12 },
          [`PUT ${base}/business/page`]: saved,
        },
        width,
      );
      expect(await screen.findByRole("heading", { level: 1, name: "הקמת העסק ב־ProMarket" })).toBeInTheDocument();
      expect(await screen.findByRole("heading", { name: "פרטי העסק", level: 2 })).toBeInTheDocument();
      expect(screen.getByText("0 מתוך 6 הושלמו")).toBeInTheDocument();

      await userEvent.type(screen.getByRole("textbox", { name: /על העסק/ }), "מתקינים מזגנים");
      await userEvent.click(screen.getByRole("button", { name: "שמירה והמשך" }));
      await waitFor(() => expect(router.state.location.search).toBe("?step=areas"));
      expect(await screen.findByRole("heading", { name: "תחומים וערים", level: 2 })).toBeInTheDocument();
    },
    20_000,
  );

  it("opens the step in the address, and verification links to its screen", async () => {
    renderAt("/o/neshima/start?step=verification", {
      [`GET ${base}/business/page`]: emptyPage,
    });
    expect(await screen.findByRole("heading", { name: "אימות העסק", level: 2 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "שליחת פרטים לאימות" })).toHaveAttribute("href", "/o/neshima/verification");
  });

  it("puts the checklist on the dashboard until the page is listed", async () => {
    renderAt("/o/neshima/today", {
      [`GET ${base}/business/page`]: { ...emptyPage, trades: [trades[0]!], cities: [cities[0]!] },
    });
    const card = await screen.findByRole("region", { name: "מעלים את העסק לאוויר" });
    expect(within(card).getByText(/1 מתוך 6 שלבים/)).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: /תמונות עבודה/ })).toHaveAttribute(
      "href",
      "/o/neshima/start?step=pictures",
    );
  });

  it.each([360, 1280])(
    "shows rule R-7's pause on the dashboard and puts the business back, at %i px",
    async (width) => {
      const paused = {
        ...fullPage,
        pausedAt: "2026-12-25T03:00:00Z",
        listing: { listed: false, missing: ["paused" as const] },
      };
      const { api } = renderAt(
        "/o/neshima/today",
        {
          [`GET ${base}/business/page`]: paused,
          [`POST ${base}/business/resume`]: fullPage,
        },
        width,
      );
      const status = await screen.findByRole("region", { name: "מצב העמוד" });
      expect(within(status).getByText("העסק הושהה בחיפוש")).toBeInTheDocument();
      await userEvent.click(within(status).getByRole("button", { name: "חזרה לחיפוש" }));
      expect(await within(status).findByText("מופיע בחיפוש")).toBeInTheDocument();
      expect(api.requests.some((r) => r.method === "POST" && r.url.endsWith("/business/resume"))).toBe(true);
    },
  );

  it("shows the listing status on the dashboard once listed", async () => {
    renderAt("/o/neshima/today", {
      [`GET ${base}/business/page`]: fullPage,
    });
    expect(await screen.findByRole("region", { name: "מצב העמוד" })).toHaveTextContent("מופיע בחיפוש");
  });
});

describe("the page's rules in the console", () => {
  it("reads prices as the public page does", () => {
    expect(priceText({ priceFromIls: 250, priceToIls: null })).toBe("החל מ־250\u00a0₪");
    expect(priceText({ priceFromIls: 900, priceToIls: 1500 })).toBe("900\u00a0₪–1,500\u00a0₪");
    expect(priceText({ priceFromIls: null, priceToIls: 400 })).toBe("עד 400\u00a0₪");
    expect(priceText({ priceFromIls: null, priceToIls: null })).toBe("לפי הצעת מחיר");
  });

  it("counts a sent verification as waiting, and publishing as done only when listed", () => {
    const steps = onboardingSteps(fullPage, verification);
    expect(steps.map((step) => step.done)).toEqual([true, true, true, true, true, true]);
    const waiting = onboardingSteps(
      { ...emptyPage, verificationStatus: "pending" },
      { ...verification, submittedAt: "2026-12-24T08:00:00Z" },
    ).find((step) => step.key === "verification")!;
    expect(waiting).toMatchObject({ done: false, waiting: true });
  });
});
