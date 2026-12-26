// @vitest-environment node
// The SEO pages, sitemaps and robots.txt of the Pages worker (M-4, docs/54 section 5).
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { HOW_IT_WORKS, HOW_IT_WORKS_LEAD, HOW_IT_WORKS_TITLE } from "./features/rules/howItWorks";
import {
  buildSeoPage,
  businessPage,
  businessType,
  clip,
  createHandler,
  injectPage,
  jsonLd,
  listPage,
  MIN_INDEXABLE_BUSINESSES,
  placeUrls,
  priceSummary,
  HOW_IT_WORKS_PAGE,
  PROS_PAGE,
  renderRobots,
  seoRoute,
  SITEMAP_MAX_PAGES,
} from "../public/_worker.js";

const API = "https://api.example";
const ORIGIN = "https://app.example";
const CHROME =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
// Built by concatenation so no literal script tag sits in the source.
const HOSTILE = "<" + "/script><" + 'script>alert(1)</script>"&';

const SHELL = readFileSync(new URL("../index.html", import.meta.url), "utf8");

const trade = { id: "t1", slug: "mizug-avir", name: "מיזוג אוויר", licensed: false };
const city = { id: "c1", slug: "raanana", name: "רעננה", area: "sharon" };
const kfarSaba = { id: "c2", slug: "kfar-saba", name: "כפר סבא", area: "sharon" };

const entry = (slug, extra = {}) => ({
  slug,
  displayName: `עסק ${slug}`,
  summary: "התקנה ותיקון מזגנים",
  coverUrl: null,
  ratingAverage: 4.8,
  ratingCount: 12,
  yearsInBusiness: 7,
  verified: true,
  priceFromIls: 250,
  responseMinutes: null,
  trades: [trade],
  cities: [city],
  ...extra,
});

const business = {
  slug: "mizug-hasharon",
  displayName: "מיזוג השרון",
  about: "התקנה, תיקון ותחזוקה של מזגנים ברעננה ובסביבה, עם אחריות על כל עבודה.",
  yearsInBusiness: 12,
  verified: true,
  trades: [trade],
  cities: [city, kfarSaba],
  priceLines: [
    { id: "l1", label: "ביקור טכנאי", priceFromIls: 250, priceToIls: null },
    { id: "l2", label: "התקנת מזגן", priceFromIls: 900, priceToIls: 1500 },
  ],
  pictures: [{ url: "https://media.example/p1.jpg?sig=x", caption: null }],
  rating: { count: 23, overall: 4.76, quality: 4.8, price: 4.6, time: 4.9, attitude: 4.8 },
};

const counts = {
  items: [
    { trade: "mizug-avir", city: "raanana", businesses: 3 },
    { trade: "mizug-avir", city: "kfar-saba", businesses: 1 },
    { trade: "chashmal", city: "raanana", businesses: 2 },
  ],
};
const cities = { items: [city, kfarSaba, { id: "c3", slug: "herzliya", name: "הרצליה", area: "sharon" }] };

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** A Map-backed stand-in for caches.default. */
function memoryCache() {
  const store = new Map();
  return {
    store,
    match: vi.fn(async (req) => store.get(req.url)?.clone()),
    put: vi.fn(async (req, res) => void store.set(req.url, res)),
  };
}

function setup(routes, { cache, apiBase = API, indexNowKey = "", legalPublished = false } = {}) {
  const fetchFn = vi.fn(async (url) => {
    const path = String(url).replace(API, "");
    const hit = typeof routes === "function" ? routes(path) : routes[path];
    return hit === undefined ? json({ code: "not_found" }, 404) : hit instanceof Response ? hit : json(hit);
  });
  const assets = vi.fn(async (req) => {
    const path = new URL(req.url).pathname;
    if (path.includes(".")) return new Response("file", { status: 200, headers: { "x-from": "assets" } });
    return new Response(SHELL, {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": "default-src 'self'",
        "x-from": "assets",
      },
    });
  });
  const handler = createHandler({ apiBase, indexNowKey, legalPublished, fetchFn, cache: cache ?? undefined });
  const pending = [];
  const call = (path, method = "GET", ua = CHROME) =>
    handler.fetch(
      new Request(`${ORIGIN}${path}`, { method, headers: { "user-agent": ua } }),
      { ASSETS: { fetch: assets } },
      {
        waitUntil: (p) => pending.push(p),
      },
    );
  return { call, assets, fetchFn, settle: () => Promise.all(pending) };
}

const listRoutes = {
  "/api/v1/public/directory?trade=mizug-avir&city=raanana&limit=20": {
    trade,
    city,
    items: [entry("mizug-hasharon"), entry("kor-baith", { ratingAverage: null, ratingCount: 0, priceFromIls: null })],
    nextCursor: null,
  },
  "/api/v1/public/directory?trade=mizug-avir&limit=20": {
    trade,
    city: null,
    items: [entry("mizug-hasharon")],
    nextCursor: null,
  },
  "/api/v1/public/directory/counts": counts,
  "/api/v1/public/cities": cities,
  "/api/v1/public/businesses/mizug-hasharon": business,
};

/** Every JSON-LD block of a page, parsed. */
const structured = (html) =>
  [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));

describe("seoRoute", () => {
  it("parses business pages, trade lists and trade and city lists", () => {
    expect(seoRoute("/p/mizug-hasharon")).toEqual({ kind: "business", slug: "mizug-hasharon" });
    expect(seoRoute("/p/mizug-hasharon/")).toEqual({ kind: "business", slug: "mizug-hasharon" });
    expect(seoRoute("/mizug-avir")).toEqual({ kind: "trade", trade: "mizug-avir" });
    expect(seoRoute("/mizug-avir/raanana/")).toEqual({ kind: "list", trade: "mizug-avir", city: "raanana" });
  });
  it("leaves the app's own screens, files and odd paths alone", () => {
    for (const p of [
      "/",
      "/me",
      "/me/notifications",
      "/inbox",
      "/login",
      "/search",
      "/app",
      "/accessibility",
      "/p",
      "/p/x",
      "/p/Bad",
      "/p/mizug-hasharon/contact",
      "/s/demo",
      "/assets/index.js",
      "/robots.txt",
      "/sitemap.xml",
      "/Mizug-Avir",
      "/mizug-avir/raanana/extra",
      "/mizug-avir//",
    ]) {
      expect(seoRoute(p), p).toBeNull();
    }
  });
});

describe("helpers", () => {
  it("jsonLd cannot close its script element", () => {
    const out = jsonLd({ name: HOSTILE, line: "a\u2028b" });
    expect(out).not.toMatch(/[<>]/);
    expect(out).not.toContain("&");
    expect(JSON.parse(out).name).toBe(HOSTILE);
  });
  it("clip keeps one line and cuts at a word", () => {
    expect(clip("  a\n b  ")).toBe("a b");
    const long = "מילה ".repeat(60);
    const cut = clip(long, 50);
    expect(cut.length).toBeLessThanOrEqual(50);
    expect(cut.endsWith("…")).toBe(true);
  });
  it("businessType picks schema.org's home trade types", () => {
    expect(businessType([trade])).toBe("HVACBusiness");
    expect(businessType([{ slug: "chashmal" }])).toBe("Electrician");
    expect(businessType([{ slug: "instalator" }])).toBe("Plumber");
    expect(businessType([{ slug: "tisporet" }])).toBe("LocalBusiness");
    expect(businessType([])).toBe("LocalBusiness");
  });
  it("robots.txt opens the public pages and points at the sitemap", () => {
    const robots = renderRobots(ORIGIN);
    expect(robots).toContain("Allow: /\n");
    expect(robots).toContain("Disallow: /me\n");
    expect(robots).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
  });
  it("placeUrls lists home, the professionals' page, each full trade once, then its full cities", () => {
    expect(MIN_INDEXABLE_BUSINESSES).toBe(3);
    // kfar-saba (1) and chashmal/raanana (2) are thin: served, but not offered to search engines.
    expect(placeUrls(ORIGIN, counts.items)).toEqual([
      `${ORIGIN}/`,
      `${ORIGIN}/pros`,
      `${ORIGIN}/how-it-works`,
      `${ORIGIN}/mizug-avir`,
      `${ORIGIN}/mizug-avir/raanana`,
    ]);
    expect(
      placeUrls(ORIGIN, [
        { trade: "me", city: "x1", businesses: 9 },
        { trade: "a-b", city: "<x>", businesses: 9 },
      ]),
    ).toEqual([`${ORIGIN}/`, `${ORIGIN}/pros`, `${ORIGIN}/how-it-works`]);
  });
  it("priceSummary needs three prices and gives the low, median and high", () => {
    const at = (...prices) => prices.map((p, i) => entry(`b${i}`, { priceFromIls: p }));
    expect(priceSummary(at(300, null, 250))).toBeNull();
    expect(priceSummary(at(400, 250, 300))).toEqual({ count: 3, low: 250, median: 300, high: 400 });
    expect(priceSummary(at(400, 250, 300, 351))).toEqual({ count: 4, low: 250, median: 326, high: 400 });
  });
});

describe("listPage", () => {
  it("renders a trade and city list with its head, breadcrumbs and item list (snapshot)", () => {
    const page = listPage({ origin: ORIGIN, trade, city, items: [entry("mizug-hasharon")], count: 3 });
    expect(page).toMatchSnapshot();
  });
  it("marks a thin list noindex until it has three businesses", () => {
    const two = listPage({ origin: ORIGIN, trade, city, items: [entry("a1"), entry("a2")], count: 2 });
    expect(two.head.noindex).toBe(true);
    const three = listPage({ origin: ORIGIN, trade, city, items: [entry("a1"), entry("a2"), entry("a3")], count: 3 });
    expect(three.head.noindex).toBe(false);
  });
  it("writes the price sentence into the body and keeps it out with fewer than three prices", () => {
    const items = [
      entry("a1", { priceFromIls: 250 }),
      entry("a2", { priceFromIls: 1500 }),
      entry("a3", { priceFromIls: 300 }),
    ];
    const page = listPage({ origin: ORIGIN, trade, city, items, count: 3 });
    expect(page.body).toContain("כמה עולה מיזוג אוויר ברעננה?");
    expect(page.body).toContain("בין 250\u00a0₪ ל־1,500\u00a0₪");
    expect(page.body).toContain("סביב 300\u00a0₪");
    const few = listPage({ origin: ORIGIN, trade, city, items: items.slice(0, 2), count: 2 });
    expect(few.body).not.toContain("כמה עולה");
  });
  it("marks an empty list noindex and leaves out the item list", () => {
    const page = listPage({ origin: ORIGIN, trade, city, items: [], count: 0 });
    expect(page.head.noindex).toBe(true);
    expect(page.head.structured.map((s) => s["@type"])).toEqual(["BreadcrumbList"]);
  });
  it("escapes business-supplied text in the body", () => {
    const page = listPage({
      origin: ORIGIN,
      trade,
      city,
      items: [entry("a1", { displayName: HOSTILE, summary: HOSTILE })],
    });
    expect(page.body).not.toContain("<" + "script");
    expect(page.body).toContain("&lt;" + "script&gt;");
  });
});

describe("businessPage", () => {
  it("renders the business with AggregateRating and breadcrumbs (snapshot)", () => {
    expect(businessPage({ origin: ORIGIN, business })).toMatchSnapshot();
  });
  it("adds the business's phone and weekly hours to the JSON-LD only when the page has them (CONTACT-1, HOURS-1)", () => {
    const hours = [0, 1, 2, 3, 4].map((weekday) => ({ weekday, ranges: [{ opens: "08:00", closes: "17:00" }] }));
    hours.push({ weekday: 5, ranges: [{ opens: "08:00", closes: "13:00" }] }, { weekday: 6, ranges: [] });
    const page = businessPage({ origin: ORIGIN, business: { ...business, phone: "+972502345678", hours } });
    const entity = page.head.structured[0];
    expect(entity.telephone).toBe("+972502345678");
    expect(entity.openingHoursSpecification).toEqual([
      {
        "@type": "OpeningHoursSpecification",
        dayOfWeek: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"],
        opens: "08:00",
        closes: "17:00",
      },
      { "@type": "OpeningHoursSpecification", dayOfWeek: ["Friday"], opens: "08:00", closes: "13:00" },
    ]);
    expect(page.body).toContain("<h2>שעות פעילות</h2>");
    expect(page.body).toContain("<li>יום שישי · 08:00–13:00</li>");
    expect(page.body).not.toContain("שבת");
    // The phone stays out of the pre-rendered text; a crawler gets it from the structured data only.
    expect(page.body).not.toContain("972502345678");

    const without = businessPage({ origin: ORIGIN, business: { ...business, phone: null, hours: null } });
    expect(without.head.structured[0].telephone).toBeUndefined();
    expect(without.head.structured[0].openingHoursSpecification).toBeUndefined();
    expect(without.body).not.toContain("שעות פעילות");
  });
  it("writes the end of the day as 23:59 in the structured hours", () => {
    const page = businessPage({
      origin: ORIGIN,
      business: { ...business, hours: [{ weekday: 2, ranges: [{ opens: "00:00", closes: "24:00" }] }] },
    });
    expect(page.head.structured[0].openingHoursSpecification[0]).toMatchObject({ opens: "00:00", closes: "23:59" });
  });
  it("has no AggregateRating without published reviews", () => {
    const page = businessPage({
      origin: ORIGIN,
      business: {
        ...business,
        rating: { count: 0, overall: null, quality: null, price: null, time: null, attitude: null },
      },
    });
    expect(page.head.structured[0].aggregateRating).toBeUndefined();
    expect(page.body).not.toContain("דירוג");
  });
  it('adds a license credential and the "מורשה" fact for a licence in force, never the number (TRUST-1)', () => {
    const page = businessPage({
      origin: ORIGIN,
      business: { ...business, licences: [{ licenceType: "רישיון חשמלאי", expiresOn: "2027-06-01" }] },
    });
    expect(page.head.structured[0].hasCredential).toEqual([
      { "@type": "EducationalOccupationalCredential", credentialCategory: "license", name: "רישיון חשמלאי" },
    ]);
    expect(page.body).toContain("מורשה · רישיון חשמלאי");
    expect(JSON.stringify(page)).not.toContain("2027-06-01");
  });
  it("has no credential without a licence", () => {
    expect(businessPage({ origin: ORIGIN, business }).head.structured[0].hasCredential).toBeUndefined();
  });
  it("works with an empty page: no about, pictures, prices, trades or cities", () => {
    const page = businessPage({
      origin: ORIGIN,
      business: { ...business, about: null, pictures: [], priceLines: [], trades: [], cities: [], rating: null },
    });
    expect(page.head.description).toContain("מיזוג השרון");
    expect(page.head.image).toBe(`${ORIGIN}/icons/icon-512.png`);
    expect(page.head.structured[0]["@type"]).toBe("LocalBusiness");
    expect(page.head.structured[0].priceRange).toBeUndefined();
    expect(page.head.structured[1].itemListElement).toHaveLength(2);
  });
});

describe("injectPage", () => {
  it("writes head and body into the app's shell and escapes everything", () => {
    const page = businessPage({ origin: ORIGIN, business: { ...business, displayName: HOSTILE, about: HOSTILE } });
    const html = injectPage(SHELL, page);
    expect(html).not.toBeNull();
    expect(html).not.toMatch(/<script>alert/);
    expect(html.match(/<title>/g)).toHaveLength(1);
    expect(html.match(/<meta name="description"/g)).toHaveLength(1);
    expect(html).toContain('<html lang="he" dir="rtl"');
    expect(html).toContain('<script type="module" src="/src/main.tsx"></script>');
    expect(structured(html)[0].name).toBe(HOSTILE);
  });
  it("refuses a shell without an empty #root", () => {
    const page = listPage({ origin: ORIGIN, trade, city, items: [] });
    expect(injectPage("<html><head></head><body></body></html>", page)).toBeNull();
  });
});

describe("handler: SEO pages", () => {
  it("serves a trade and city list to every visitor, with the shell's headers", async () => {
    const { call } = setup(listRoutes);
    const res = await call("/mizug-avir/raanana");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(res.headers.get("content-security-policy")).toBe("default-src 'self'");
    const html = await res.text();
    expect(html).toContain("<title>מיזוג אוויר ברעננה | ProMarket</title>");
    expect(html).toContain(`<link rel="canonical" href="${ORIGIN}/mizug-avir/raanana">`);
    expect(html).toContain(`<link rel="alternate" hreflang="he-IL" href="${ORIGIN}/mizug-avir/raanana">`);
    expect(html).toContain('<meta property="og:locale" content="he_IL">');
    expect(html).toContain("3 בעלי מקצוע למיזוג אוויר ברעננה");
    expect(html).toContain('<a href="/p/kor-baith">');
    const types = structured(html).map((s) => s["@type"]);
    expect(types).toEqual(["BreadcrumbList", "ItemList"]);
    expect(structured(html)[1].itemListElement[0].url).toBe(`${ORIGIN}/p/mizug-hasharon`);
  });

  it("serves a trade's landing list with links to its cities", async () => {
    const { call } = setup(listRoutes);
    const html = await (await call("/mizug-avir/")).text();
    expect(html).toContain("<title>מיזוג אוויר באזור השרון | ProMarket</title>");
    expect(html).toContain(`<link rel="canonical" href="${ORIGIN}/mizug-avir">`);
    expect(html).toContain('<a href="/mizug-avir/raanana">מיזוג אוויר ברעננה</a>');
    expect(html).toContain('<a href="/mizug-avir/kfar-saba">');
    expect(html).not.toContain("herzliya");
  });

  it("serves a business page with LocalBusiness JSON-LD and no personal data", async () => {
    const { call } = setup(listRoutes);
    const html = await (await call("/p/mizug-hasharon")).text();
    const [entity, crumbs] = structured(html);
    expect(entity["@type"]).toBe("HVACBusiness");
    expect(entity.aggregateRating).toEqual({
      "@type": "AggregateRating",
      ratingValue: 4.8,
      reviewCount: 23,
      bestRating: 5,
      worstRating: 1,
    });
    expect(entity.priceRange).toBe("₪250–₪1,500");
    expect(crumbs.itemListElement.map((i) => i.name)).toEqual([
      "ראשי",
      "מיזוג אוויר",
      "מיזוג אוויר ברעננה",
      "מיזוג השרון",
    ]);
    expect(html).toContain('<meta property="og:image" content="https://media.example/p1.jpg?sig=x">');
    expect(Object.keys(entity).sort()).toEqual(
      [
        "@context",
        "@id",
        "@type",
        "aggregateRating",
        "areaServed",
        "description",
        "image",
        "name",
        "priceRange",
        "url",
      ].sort(),
    );
    expect(html.slice(html.indexOf('<div id="root">'))).not.toMatch(/telephone|טלפון|email|@/i);
  });

  it("answers 404 with noindex for an unknown trade, city or business, and still serves the app", async () => {
    const { call } = setup(listRoutes);
    for (const path of ["/p/nobody-here", "/mizug-avir/eilat", "/nagarut"]) {
      const res = await call(path);
      expect(res.status, path).toBe(404);
      const html = await res.text();
      expect(html).toContain('<meta name="robots" content="noindex">');
      expect(html).toContain('<div id="root"></div>');
    }
  });

  it("gives the plain app when the API fails, is rate limited or throws", async () => {
    for (const routes of [() => json({}, 500), () => json({}, 429)]) {
      const { call } = setup(routes);
      const res = await call("/mizug-avir/raanana");
      expect(res.status).toBe(200);
      expect(res.headers.get("x-from")).toBe("assets");
      expect(await res.text()).toBe(SHELL);
    }
    const assets = vi.fn(async () => new Response(SHELL, { headers: { "content-type": "text/html" } }));
    const boom = createHandler({ apiBase: API, fetchFn: () => Promise.reject(new Error("net")) });
    const res = await boom.fetch(new Request(`${ORIGIN}/p/mizug-hasharon`), { ASSETS: { fetch: assets } });
    expect(await res.text()).toBe(SHELL);
  });

  it("passes other paths, other methods and an unconfigured API straight to the app", async () => {
    const { call, fetchFn, assets } = setup(listRoutes);
    for (const [path, method] of [
      ["/me", "GET"],
      ["/p/mizug-hasharon/contact", "GET"],
      ["/mizug-avir/raanana", "POST"],
    ]) {
      const res = await call(path, method);
      expect(res.headers.get("x-from")).toBe("assets");
    }
    expect(fetchFn).not.toHaveBeenCalled();
    expect(assets).toHaveBeenCalledTimes(3);
    const bare = setup(listRoutes, { apiBase: "__PROMARKET_API_URL__" });
    expect(await (await bare.call("/mizug-avir/raanana")).text()).toBe(SHELL);
    expect(bare.fetchFn).not.toHaveBeenCalled();
  });

  it("reads the API through the edge cache", async () => {
    const cache = memoryCache();
    const { call, fetchFn, settle } = setup(listRoutes, { cache });
    await call("/p/mizug-hasharon");
    await settle();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const stored = cache.store.get(`${API}/api/v1/public/businesses/mizug-hasharon`);
    expect(stored.headers.get("cache-control")).toBe("public, max-age=300");
    await call("/p/mizug-hasharon");
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});

describe("handler: robots.txt and sitemaps", () => {
  it("serves robots.txt even without an API", async () => {
    const { call } = setup({}, { apiBase: "" });
    const res = await call("/robots.txt");
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("public, max-age=86400");
    expect(await res.text()).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
  });

  it("serves the sitemap index", async () => {
    const { call } = setup({});
    const res = await call("/sitemap.xml");
    expect(res.headers.get("content-type")).toBe("application/xml; charset=utf-8");
    const xml = await res.text();
    expect(xml).toContain("<sitemapindex");
    expect(xml).toContain(`<loc>${ORIGIN}/sitemaps/places.xml</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/sitemaps/businesses.xml</loc>`);
  });

  it("lists the full trade and city pairs from the counts and leaves the thin ones out", async () => {
    const { call } = setup(listRoutes);
    const xml = await (await call("/sitemaps/places.xml")).text();
    expect(xml).toContain(`<loc>${ORIGIN}/mizug-avir/raanana</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/pros</loc>`);
    expect(xml).not.toContain(`<loc>${ORIGIN}/mizug-avir/kfar-saba</loc>`);
    expect(xml).not.toContain(`<loc>${ORIGIN}/chashmal</loc>`);
  });

  it("serves the IndexNow key file only when a valid key is built in", async () => {
    const key = "indexnow-test-key";
    const { call } = setup({}, { indexNowKey: key, apiBase: "" });
    const res = await call(`/${key}.txt`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await res.text()).toBe(key);
    expect((await call("/other0123456789.txt")).headers.get("x-from")).toBe("assets");
    const unset = setup({}, { indexNowKey: "__PROMARKET_INDEXNOW_KEY__" });
    expect((await unset.call("/__PROMARKET_INDEXNOW_KEY__.txt")).headers.get("x-from")).toBe("assets");
  });

  it("pages the slug list for every business page", async () => {
    const pages = {
      "/api/v1/public/directory/slugs?limit=1000": { items: ["aaa1", "bbb2", "<bad>"], nextCursor: "abc" },
      "/api/v1/public/directory/slugs?limit=1000&cursor=abc": { items: ["ccc3"], nextCursor: null },
    };
    const cache = memoryCache();
    const { call, fetchFn, settle } = setup(pages, { cache });
    const xml = await (await call("/sitemaps/businesses.xml")).text();
    await settle();
    for (const slug of ["aaa1", "bbb2", "ccc3"]) expect(xml).toContain(`<loc>${ORIGIN}/p/${slug}</loc>`);
    expect(xml).not.toContain("bad");
    expect(fetchFn).toHaveBeenCalledTimes(2);
    // The second request is the edge's copy.
    await call("/sitemaps/businesses.xml");
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("stops paging at the subrequest budget", async () => {
    const { call, fetchFn } = setup(() => json({ items: ["a1"], nextCursor: "more" }));
    await call("/sitemaps/businesses.xml");
    expect(fetchFn).toHaveBeenCalledTimes(SITEMAP_MAX_PAGES);
  });

  it("falls back to the app for an unknown sitemap or an API failure", async () => {
    const { call } = setup(() => json({}, 500));
    expect((await call("/sitemaps/places.xml")).headers.get("x-from")).toBe("assets");
    expect((await call("/sitemaps/other.xml")).headers.get("x-from")).toBe("assets");
  });
});

describe("handler: the professionals' page", () => {
  it("pre-renders /pros with its head and plans, without the API, keeping the shell's headers", async () => {
    const { call, fetchFn } = setup({}, { apiBase: "" });
    for (const path of ["/pros", "/pros/"]) {
      const res = await call(path);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-security-policy")).toBe("default-src 'self'");
      const html = await res.text();
      expect(html).toContain(`<link rel="canonical" href="${ORIGIN}/pros">`);
      expect(html).toContain(`<title>${PROS_PAGE.title}</title>`);
      expect(html).toContain("49\u00a0₪ לחודש, נעול לתמיד");
      expect(html).not.toContain('name="robots"');
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("handler: the customers' rules page and the legal pages (LEGAL-1)", () => {
  it("says the same on /how-it-works as the app's page does", () => {
    expect(HOW_IT_WORKS_PAGE.heading).toBe(HOW_IT_WORKS_TITLE);
    expect(HOW_IT_WORKS_PAGE.description).toBe(HOW_IT_WORKS_LEAD);
    expect(HOW_IT_WORKS_PAGE.sections).toEqual(HOW_IT_WORKS);
  });

  it("pre-renders /how-it-works with its head, without the API", async () => {
    const { call, fetchFn } = setup({}, { apiBase: "" });
    for (const path of ["/how-it-works", "/how-it-works/"]) {
      const res = await call(path);
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain(`<link rel="canonical" href="${ORIGIN}/how-it-works">`);
      expect(html).toContain(`<title>${HOW_IT_WORKS_PAGE.title}</title>`);
      expect(html).toContain("מי רואה את מספר הטלפון שלי");
      expect(html).not.toContain('name="robots"');
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("never reads a reserved path as a trade, and serves the terms and privacy pages noindex until published", async () => {
    for (const path of ["/accessibility", "/app", "/terms", "/privacy", "/how-it-works"])
      expect(seoRoute(path)).toBeNull();
    const draft = setup({}, { apiBase: "" });
    for (const path of ["/terms", "/privacy", "/terms/"]) {
      const res = await draft.call(path);
      expect(res.headers.get("x-robots-tag")).toBe("noindex");
      expect(res.headers.get("x-from")).toBe("assets");
    }
    const published = setup({}, { apiBase: "", legalPublished: true });
    expect((await published.call("/terms")).headers.get("x-robots-tag")).toBeNull();
    expect(draft.fetchFn).not.toHaveBeenCalled();
  });
});

describe("buildSeoPage", () => {
  it("leaves the count out of a trade list with more than one page", async () => {
    const read = async (path) =>
      path.startsWith("/api/v1/public/directory?")
        ? { status: 200, body: { trade, city: null, items: [entry("a1")], nextCursor: "x" } }
        : { status: 200, body: path.endsWith("counts") ? counts : cities };
    const built = await buildSeoPage({ kind: "trade", trade: "mizug-avir" }, ORIGIN, read);
    expect(built.page.head.description.startsWith("1 ")).toBe(false);
    expect(built.page.head.description).toContain("בעלי מקצוע למיזוג אוויר באזור השרון");
  });
});
