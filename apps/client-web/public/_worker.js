// Cloudflare Pages advanced-mode worker. Two jobs:
//
// 1. SEO pages (M-4, docs/54 section 5): `/<trade>/<city>`, `/<trade>` and `/p/<slug>` get the app's own index.html
//    with a server-written head (title, description, canonical, hreflang, Open Graph, JSON-LD) and a small pre-rendered
//    body inside #root, for every visitor; the SPA replaces that body when it starts. Plus `/sitemap.xml`,
//    `/sitemaps/*.xml` and `/robots.txt`. API reads are cached at the edge (Cache API, free). A link preview of a
//    business is its `/p/<slug>` page's Open Graph head.
// 2. Old studio links (docs/57 SR-7): Tempo's studio app lived at `/s/<slug>/...`; the business page `/p/<slug>`
//    replaced it, so `/s/<slug>` and anything under it answer 301 to `/p/<slug>`.
//
// Every other request, and any API failure, goes to the static app untouched (env.ASSETS.fetch), so the `_headers`
// Content-Security-Policy and the single-page-app fallback are exactly the ones Pages applies today.
//
// The API origin is written into API_BASE at build time by the `promarketPreviewWorker` plugin in vite.config.ts, from
// VITE_API_URL (the variable the app already uses). Without it the worker serves robots.txt and the old-link
// redirects and passes everything else through. `_routes.json` keeps the static files and the signed-in screens away
// from the worker, so they cost no Functions request.

const API_BASE = "__PROMARKET_API_URL__";
// The IndexNow key (MKT-1, docs/61 section 2): search engines that support IndexNow (Bing, Yandex, Seznam, Naver) read
// it at /<key>.txt to confirm that a submission came from the site. Public by design; written at build time from
// VITE_INDEXNOW_KEY. Unset, no key file is served.
const INDEXNOW_KEY = "__PROMARKET_INDEXNOW_KEY__";
// "true" when the build publishes the terms and privacy pages (VITE_LEGAL_PUBLISHED, task LEGAL-1); anything else keeps them noindex.
const LEGAL_PUBLISHED = "__PROMARKET_LEGAL_PUBLISHED__";

/**
 * The business page an old studio link (`/s/<slug>`, `/s/<slug>/...`) now leads to, or null for any other path.
 * @returns {string | null}
 */
export function studioRedirect(pathname) {
  const match = /^\/s\/([a-z0-9][a-z0-9-]{1,38}[a-z0-9])(\/.*)?$/.exec(pathname);
  return match ? `/p/${match[1]}` : null;
}

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

// ---------------------------------------------------------------------------------------------------------------------
// SEO pages and sitemap (M-4, docs/54 section 5)
// ---------------------------------------------------------------------------------------------------------------------

const SITE_NAME = "ProMarket";
const AREA_NAME = "השרון";
const HOME_NAME = "ראשי";

/** A business's slug, as the API's path parameter allows it. */
const BUSINESS_SLUG = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
/** A trade's or a city's slug, as the app reads it (`isPlaceSlug` in src/features/directory/directory.ts). */
const PLACE_SLUG = /^[a-z][a-z0-9-]{0,38}[a-z0-9]$/;
/** First path segments that are the app's own screens or files, never a trade (kept in step with directory.ts). */
const RESERVED_SEGMENTS = new Set([
  "accessibility",
  "app",
  "assets",
  "auth",
  "how-it-works",
  "icons",
  "inbox",
  "invite",
  "join",
  "login",
  "me",
  "p",
  "privacy",
  "profile",
  "pros",
  "r",
  "s",
  "screenshots",
  "search",
  "sitemaps",
  "terms",
]);

const isPlace = (slug) => PLACE_SLUG.test(slug) && !RESERVED_SEGMENTS.has(slug);

/**
 * Parses an SEO path. `/p/<slug>` is a business page, `/<trade>` a trade's landing list, `/<trade>/<city>` the trade
 * and city list; one trailing slash is allowed. Returns null for anything else.
 * @returns {{ kind: "business", slug: string } | { kind: "trade", trade: string } | { kind: "list", trade: string, city: string } | null}
 */
export function seoRoute(pathname) {
  const path = pathname.length > 1 ? pathname.replace(/\/$/, "") : pathname;
  const parts = path.split("/").slice(1);
  if (parts.length === 2 && parts[0] === "p")
    return BUSINESS_SLUG.test(parts[1]) ? { kind: "business", slug: parts[1] } : null;
  if (parts.length === 1 && isPlace(parts[0])) return { kind: "trade", trade: parts[0] };
  if (parts.length === 2 && isPlace(parts[0]) && PLACE_SLUG.test(parts[1])) {
    return { kind: "list", trade: parts[0], city: parts[1] };
  }
  return null;
}

/** JSON for an inline `<script type="application/ld+json">`: no `<`, `>` or `&` can close the element. */
export function jsonLd(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/** One line of at most `max` characters, cut at a word with an ellipsis. */
export function clip(text, max = 155) {
  const line = String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (line.length <= max) return line;
  const cut = line.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** The list's title, as the app's `resultsTitle` writes it. */
export function placeTitle(trade, city) {
  const what = trade ? trade.name : "בעלי מקצוע";
  return city ? `${what} ב${city.name}` : `${what} באזור ${AREA_NAME}`;
}

const ils = (n) => `₪${Number(n).toLocaleString("en-US")}`;

function ratingLine(average, count) {
  if (average === null || average === undefined || !(count > 0)) return null;
  const reviews = count === 1 ? "ביקורת אחת" : `${count} ביקורות`;
  return `דירוג ${Number(average).toFixed(1)} מתוך 5 (${reviews})`;
}

/**
 * A trade and city page with fewer listed businesses than this is thin: it is served, but marked noindex and left out
 * of the sitemap until it fills up (MKT-1, docs/61 section 2). One empty page is harmless; many near-empty ones teach
 * search engines that the whole site is thin.
 */
export const MIN_INDEXABLE_BUSINESSES = 3;

/**
 * "How much does it cost" for a list: the lowest, typical (median) and highest starting price the listed businesses
 * published. Null with fewer than three prices, so no single business's price stands for a whole trade.
 * @returns {{ count: number, low: number, median: number, high: number } | null}
 */
export function priceSummary(items) {
  const prices = (items ?? [])
    .map((entry) => entry?.priceFromIls)
    .filter((n) => typeof n === "number" && Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
  if (prices.length < 3) return null;
  const mid = Math.floor(prices.length / 2);
  const median = prices.length % 2 ? prices[mid] : Math.round((prices[mid - 1] + prices[mid]) / 2);
  return { count: prices.length, low: prices[0], median, high: prices.at(-1) };
}

/** A price as the app writes it (`shekels` in src/shared/utilities/shekels.ts): "1,500 ₪", never broken apart. */
const shekels = (n) => `${Number(n).toLocaleString("he-IL", { maximumFractionDigits: 0 })}\u00a0₪`;

/** The price summary as one sentence, the same words as the app's `priceSummaryLine` (directory.ts). */
export function priceSummaryLine(trade, where, summary) {
  return `מחיר ${trade.name} ${where}: לפי המחירונים של ${summary.count} בעלי מקצוע כאן, מחיר ההתחלה נע בין ${shekels(
    summary.low,
  )} ל־${shekels(summary.high)}, ובדרך כלל כ־${shekels(summary.median)}.`;
}

/** schema.org's most specific type for a business's first trade; every launch trade is a home trade. */
const TRADE_TYPES = { "mizug-avir": "HVACBusiness", instalator: "Plumber", chashmal: "Electrician" };

export function businessType(trades) {
  return TRADE_TYPES[trades?.[0]?.slug] ?? "LocalBusiness";
}

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const HEBREW_DAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];

/**
 * schema.org `openingHoursSpecification` for the weekly hours (task HOURS-1): one entry per distinct range, listing the
 * weekdays that share it ("24:00", the end of the day, is written 23:59). Empty without hours.
 */
export function openingHoursSpecification(hours) {
  const byRange = new Map();
  for (const day of hours ?? []) {
    for (const range of day.ranges ?? []) {
      const closes = range.closes === "24:00" ? "23:59" : range.closes;
      const key = `${range.opens}|${closes}`;
      byRange.set(key, [...(byRange.get(key) ?? []), DAY_NAMES[day.weekday]]);
    }
  }
  return [...byRange].map(([key, days]) => {
    const [opens, closes] = key.split("|");
    return { "@type": "OpeningHoursSpecification", dayOfWeek: days, opens, closes };
  });
}

function breadcrumbs(items) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

/**
 * The head and body of a trade and city list, or a trade's landing list. Public directory fields only.
 * @param {{ origin: string, trade: object, city: object | null, items: object[], count?: number | null, cityLinks?: { slug: string, name: string, businesses: number }[] }} data
 */
export function listPage({ origin, trade, city, items, count = null, cityLinks = [] }) {
  const title = placeTitle(trade, city);
  const path = city ? `/${trade.slug}/${city.slug}` : `/${trade.slug}`;
  const total = count ?? 0;
  const where = city ? `ב${city.name}` : `באזור ${AREA_NAME}`;
  const prices = priceSummary(items);
  const priceLine = prices ? priceSummaryLine(trade, where, prices) : null;
  const description =
    total > 0 && items.length > 0
      ? `${total === 1 ? "בעל מקצוע אחד" : `${total} בעלי מקצוע`} ל${trade.name} ${where}, עם דירוגים של לקוחות מאומתים. משווים, קוראים ביקורות ופונים ישירות, בלי עמלה.`
      : `בעלי מקצוע ל${trade.name} ${where}, עם דירוגים של לקוחות מאומתים.`;
  const crumbs = [
    { name: HOME_NAME, url: `${origin}/` },
    { name: trade.name, url: `${origin}/${trade.slug}` },
  ];
  if (city) crumbs.push({ name: title, url: `${origin}${path}` });
  const structured = [breadcrumbs(crumbs)];
  if (items.length > 0) {
    structured.push({
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: title,
      numberOfItems: items.length,
      itemListElement: items.map((entry, index) => ({
        "@type": "ListItem",
        position: index + 1,
        url: `${origin}/p/${entry.slug}`,
        name: entry.displayName,
      })),
    });
  }

  const cards = items
    .map((entry) => {
      const facts = [
        ratingLine(entry.ratingAverage, entry.ratingCount),
        entry.verified ? "עסק מאומת" : null,
        entry.licenceLabel ? `מורשה · ${entry.licenceLabel}` : null,
        entry.priceFromIls !== null && entry.priceFromIls !== undefined ? `החל מ־${ils(entry.priceFromIls)}` : null,
      ].filter(Boolean);
      return `<li><h2><a href="/p/${escapeHtml(entry.slug)}">${escapeHtml(entry.displayName)}</a></h2>${
        entry.summary ? `<p>${escapeHtml(clip(entry.summary, 160))}</p>` : ""
      }${facts.length ? `<p>${escapeHtml(facts.join(" · "))}</p>` : ""}</li>`;
    })
    .join("");
  const cities = cityLinks.length
    ? `<nav aria-label="ערים"><h2>${escapeHtml(trade.name)} לפי עיר</h2><ul>${cityLinks
        .map(
          (c) =>
            `<li><a href="/${escapeHtml(trade.slug)}/${escapeHtml(c.slug)}">${escapeHtml(placeTitle(trade, c))}</a></li>`,
        )
        .join("")}</ul></nav>`
    : "";
  const crumbLinks = crumbs
    .slice(0, -1)
    .map((c) => `<a href="${escapeHtml(new URL(c.url).pathname)}">${escapeHtml(c.name)}</a> › `)
    .join("");
  const body = `<main><nav aria-label="פירורי לחם">${crumbLinks}${escapeHtml(crumbs.at(-1).name)}</nav><h1>${escapeHtml(
    title,
  )}</h1><p>${escapeHtml(description)}</p>${priceLine ? `<p>${escapeHtml(priceLine)}</p>` : ""}${
    items.length ? `<ol>${cards}</ol>` : ""
  }${cities}</main>`;

  return {
    head: {
      title: `${title} | ${SITE_NAME}`,
      description,
      canonical: `${origin}${path}`,
      image: `${origin}/icons/icon-512.png`,
      largeImage: false,
      // A trade and city page needs MIN_INDEXABLE_BUSINESSES; a trade's landing page needs them across its cities.
      noindex: Math.max(total, items.length) < MIN_INDEXABLE_BUSINESSES,
      structured,
    },
    body,
  };
}

/**
 * The head and body of a business's public page (`GET /api/v1/public/businesses/{slug}`, M-2, rating M-8). Public
 * fields only: no phone, no person, no review text or reviewer.
 */
export function businessPage({ origin, business }) {
  const trades = business.trades ?? [];
  const cities = business.cities ?? [];
  const url = `${origin}/p/${business.slug}`;
  const tradeNames = trades.map((t) => t.name).join(", ");
  const cityNames = cities.map((c) => c.name).join(", ");
  const what = [tradeNames, cityNames ? `ב${cityNames}` : ""].filter(Boolean).join(" ");
  const rating = business.rating ?? null;
  const hasRating = Boolean(rating && rating.count > 0 && rating.overall !== null && rating.overall !== undefined);
  const description = business.about
    ? clip(business.about)
    : clip(
        `${business.displayName}${what ? `: ${what}` : ""}. פרטים, מחירון וביקורות של לקוחות מאומתים ב־${SITE_NAME}.`,
      );
  const pictures = (business.pictures ?? []).filter((p) => typeof p?.url === "string");
  const prices = (business.priceLines ?? [])
    .flatMap((line) => [line.priceFromIls, line.priceToIls])
    .filter((n) => typeof n === "number");

  const entity = {
    "@context": "https://schema.org",
    "@type": businessType(trades),
    "@id": `${url}#business`,
    name: business.displayName,
    url,
    description,
  };
  if (pictures.length) entity.image = pictures.slice(0, 3).map((p) => p.url);
  if (cities.length) entity.areaServed = cities.map((c) => ({ "@type": "City", name: c.name }));
  if (prices.length) {
    const low = Math.min(...prices);
    const high = Math.max(...prices);
    entity.priceRange = low === high ? ils(low) : `${ils(low)}–${ils(high)}`;
  }
  // The business's own phone, only when its owner switched it on; and its weekly hours (tasks CONTACT-1, HOURS-1).
  if (typeof business.phone === "string" && business.phone) entity.telephone = business.phone;
  const hoursSpec = openingHoursSpecification(business.hours);
  if (hoursSpec.length) entity.openingHoursSpecification = hoursSpec;
  if (hasRating) {
    entity.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: Math.round(rating.overall * 10) / 10,
      reviewCount: rating.count,
      bestRating: 5,
      worstRating: 1,
    };
  }
  // Task TRUST-1: a licence in force, checked by ProMarket's team, as a schema.org credential (type only; the number
  // and the holder's name are never public).
  const licenceTypes = [...new Set((business.licences ?? []).map((l) => l?.licenceType).filter(Boolean))];
  if (licenceTypes.length) {
    entity.hasCredential = licenceTypes.map((name) => ({
      "@type": "EducationalOccupationalCredential",
      credentialCategory: "license",
      name,
    }));
  }
  const crumbs = [{ name: HOME_NAME, url: `${origin}/` }];
  if (trades[0]) crumbs.push({ name: trades[0].name, url: `${origin}/${trades[0].slug}` });
  if (trades[0] && cities[0]) {
    crumbs.push({ name: placeTitle(trades[0], cities[0]), url: `${origin}/${trades[0].slug}/${cities[0].slug}` });
  }
  crumbs.push({ name: business.displayName, url });

  const facts = [
    hasRating ? ratingLine(rating.overall, rating.count) : null,
    business.verified ? "עסק מאומת" : null,
    ...licenceTypes.map((type) => `מורשה · ${type}`),
    typeof business.yearsInBusiness === "number" && business.yearsInBusiness > 0
      ? `${business.yearsInBusiness} שנות ניסיון`
      : null,
  ].filter(Boolean);
  const priceList = (business.priceLines ?? [])
    .map((line) => {
      const from = typeof line.priceFromIls === "number" ? line.priceFromIls : null;
      const to = typeof line.priceToIls === "number" ? line.priceToIls : null;
      const price =
        from !== null && to !== null ? `${ils(from)}–${ils(to)}` : from !== null ? `החל מ־${ils(from)}` : "";
      return `<li>${escapeHtml(line.label)}${price ? ` · ${escapeHtml(price)}` : ""}</li>`;
    })
    .join("");
  const hoursList = (business.hours ?? [])
    .filter((day) => (day.ranges ?? []).length > 0)
    .map(
      (day) =>
        `<li>יום ${HEBREW_DAYS[day.weekday]} · ${day.ranges
          .map((r) => `${r.opens}–${r.closes === "24:00" ? "00:00" : r.closes}`)
          .join(", ")}</li>`,
    )
    .join("");
  const crumbLinks = crumbs
    .slice(0, -1)
    .map((c) => `<a href="${escapeHtml(new URL(c.url).pathname)}">${escapeHtml(c.name)}</a> › `)
    .join("");
  const body = `<main><nav aria-label="פירורי לחם">${crumbLinks}${escapeHtml(business.displayName)}</nav><h1>${escapeHtml(
    business.displayName,
  )}</h1>${what ? `<p>${escapeHtml(what)}</p>` : ""}${facts.length ? `<p>${escapeHtml(facts.join(" · "))}</p>` : ""}${
    business.about ? `<p>${escapeHtml(business.about)}</p>` : ""
  }${priceList ? `<h2>מחירון</h2><ul>${priceList}</ul>` : ""}${
    hoursList ? `<h2>שעות פעילות</h2><ul>${hoursList}</ul>` : ""
  }<p><a href="/p/${escapeHtml(business.slug)}/contact">שליחת פנייה</a></p></main>`;

  return {
    head: {
      title: `${business.displayName}${what ? ` · ${what}` : ""} | ${SITE_NAME}`,
      description,
      canonical: url,
      image: pictures[0]?.url ?? `${origin}/icons/icon-512.png`,
      largeImage: pictures.length > 0,
      noindex: false,
      structured: [entity, breadcrumbs(crumbs)],
    },
    body,
  };
}

/**
 * The professionals' landing page `/pros` (MKT-1, docs/61 section 3): the same promise, steps and plans as the app's
 * ProsPage (src/features/pros), pre-rendered so search engines and link previews read it. No API read.
 */
export const PROS_PAGE = {
  title: "ProMarket לבעלי מקצוע: לקוחות מהאזור, בלי עמלות",
  description:
    "דף עסק עם מחירון, תמונות וביקורות מאומתות, ופניות ישירות מלקוחות באזור. מנוי חודשי קבוע, בלי עמלה על עבודות. 30 יום ראשונים חינם.",
  lead: "לקוחות באזור מחפשים בעל מקצוע, מוצאים את דף העסק שלכם ופונים ישירות אליכם. אתם משלמים מנוי חודשי קבוע, ללא עמלה על העבודות.",
  points: [
    ["בלי עמלות", "מנוי חודשי קבוע. כל שקל שהלקוח משלם על העבודה נשאר אצלכם."],
    [
      "ביקורות אמיתיות בלבד",
      "רק לקוח שפנה אליכם דרך ProMarket או שקיבל מכם קישור לביקורת יכול לכתוב ביקורת. אין ביקורות של מתחרים או של מי שלא עבד איתכם.",
    ],
    [
      "פניות ישירות אליכם",
      "הלקוח כותב לכם מדף העסק, ואתם עונים לו בצ׳אט או בטלפון. בלי מתווך ובלי מכרז בין עשרה בעלי מקצוע.",
    ],
  ],
  steps: [
    "נרשמים עם מספר הנייד, בלי סיסמה.",
    "בונים את דף העסק: תחומים, ערים, מחירון ותמונות של עבודות.",
    "מקבלים פניות, ואחרי כל עבודה שולחים ללקוח קישור לביקורת.",
  ],
  plans: [
    ["30 הימים הראשונים", "חינם"],
    ["מחיר מייסדים, ל־50 העסקים הראשונים בכל אזור", `${shekels(49)} לחודש, נעול לתמיד`],
    ["מחיר רגיל", `${shekels(69)} לחודש`],
  ],
};

export function prosPage({ origin }) {
  const p = PROS_PAGE;
  const url = `${origin}/pros`;
  const body = `<main><h1>${escapeHtml(p.title)}</h1><p>${escapeHtml(p.lead)}</p><ul>${p.points
    .map(([title, text]) => `<li><h2>${escapeHtml(title)}</h2><p>${escapeHtml(text)}</p></li>`)
    .join(
      "",
    )}</ul><h2>איך זה עובד</h2><ol>${p.steps.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ol><h2>מחיר</h2><ul>${p.plans
    .map(([what, price]) => `<li>${escapeHtml(what)}: ${escapeHtml(price)}</li>`)
    .join("")}</ul></main>`;
  return {
    head: {
      title: p.title,
      description: p.description,
      canonical: url,
      image: `${origin}/icons/icon-512.png`,
      largeImage: false,
      noindex: false,
      structured: [
        breadcrumbs([
          { name: HOME_NAME, url: `${origin}/` },
          { name: "לבעלי מקצוע", url },
        ]),
      ],
    },
    body,
  };
}

/**
 * `/how-it-works` (task LEGAL-1): the customer's rules, pre-rendered from the same text as the app's HowItWorksPage
 * (src/features/rules/howItWorks.ts; a test keeps the two equal). No API read.
 */
export const HOW_IT_WORKS_PAGE = {
  title: "איך ProMarket עובד | ProMarket",
  heading: "איך ProMarket עובד",
  description:
    "ProMarket היא מדריך של בעלי מקצוע באזור. כאן מוסבר איך אנחנו שומרים על הפרטים שלכם, על אמינות הביקורות ועל כללים ברורים לכולם.",
  sections: [
    {
      id: "directory",
      title: "מי אנחנו ומה אנחנו לא",
      paragraphs: [
        "ProMarket היא מדריך: אנחנו עוזרים לכם למצוא בעל מקצוע לפי תחום ועיר, לפנות אליו ולקרוא ביקורות. אנחנו לא צד לעסקה.",
        "את העבודה, המחיר והתשלום סוגרים אתם מול בעל המקצוע. אנחנו לא לוקחים עמלה, לא מחזיקים את הכסף ולא מעסיקים את בעלי המקצוע.",
        "בעלי מקצוע משלמים מנוי חודשי קבוע כדי להופיע במדריך. הסימון ״עסק מאומת״ אומר שבדקנו את מספר הרישום (ובתחומים עם רישיון גם את הרישיון) מול מאגרים ציבוריים, ולא יותר מזה.",
      ],
    },
    {
      id: "phone",
      title: "מי רואה את מספר הטלפון שלי",
      paragraphs: [
        "רק בעל מקצוע שפניתם אליו. לפני שנשלחה פנייה, אף עסק לא רואה את הטלפון שלכם. אחרי שנשלחה, העסק שקיבל אותה רואה את השם, העיר, תוכן הפנייה והטלפון, ורשאי להשתמש בהם רק כדי לענות לכם ולתת את השירות.",
        "הטלפון שלכם לא מתפרסם לעולם, גם לא בביקורת שכתבתם. בביקורת מופיעים השם הפרטי ואות ראשונה של שם המשפחה.",
        "כדי לשלוח פנייה או לכתוב ביקורת צריך חשבון עם מספר טלפון שאומת בקוד אימות.",
      ],
    },
    {
      id: "reviews",
      title: "מי יכול לכתוב ביקורת",
      paragraphs: [
        "רק לקוח עם טלפון מאומת, ורק אם שלח פנייה לאותו עסק דרך ProMarket או קיבל מהעסק קישור לכתיבת ביקורת. אפשר לכתוב ביקורת אחת לעסק בכל 90 יום.",
        "עסק לא יכול לערוך או למחוק ביקורת, ולא להציע הטבה או תשלום תמורתה. הוא יכול להגיב פעם אחת בפומבי, ולדווח עלינו אם לדעתו הביקורת לא תקינה.",
        "ביקורות חיוביות ושליליות מוצגות זו לצד זו. אנחנו לא מוחקים ביקורת רק כי היא שלילית.",
      ],
    },
    {
      id: "disputes",
      title: "ומה אם יש בעיה",
      paragraphs: [
        "ביקורת שנראית לכם לא נכונה או פוגענית: מתחת לכל ביקורת יש ״דיווח על הביקורת״. צוות ProMarket בודק כל דיווח בתוך 3 ימים. ביקורת שדווחה בגלל מידע אישי מוסתרת מיד, עד שנחליט.",
        "מחלוקת על העבודה עצמה, על המחיר או על האיכות היא בינכם לבין בעל המקצוע. אנחנו לא מכריעים בה. הביקורת והתגובה של העסק הן הדרך להשמיע את הצד שלכם.",
        "בעל מקצוע שלא עונה לפניות שלוש פעמים ברצף בתוך 24 שעות מושהה מהמדריך עד שיחזור לפעילות, כדי שלא תחכו לשווא.",
      ],
    },
    {
      id: "data",
      title: "הנתונים שלי: הורדה ומחיקה",
      paragraphs: [
        "אפשר להוריד קובץ עם כל המידע שנשמר עליכם במסך ״החשבון שלי״, ב״ייצוא המידע שלי״.",
        "אפשר למחוק את החשבון במסך ״החשבון שלי״, ב״מחיקת החשבון״. ההודעות והתמונות שלכם בפניות נמחקות, וביקורת שכתבתם נשארת בלי שם, תחת ״לקוח מאומת״. ההודעות שהעסק כתב נשמרות אצלו עד 24 חודשים מהפעילות האחרונה בפנייה.",
      ],
    },
  ],
};

export function howItWorksPage({ origin }) {
  const p = HOW_IT_WORKS_PAGE;
  const url = `${origin}/how-it-works`;
  const body = `<main><h1>${escapeHtml(p.heading)}</h1><p>${escapeHtml(p.description)}</p>${p.sections
    .map(
      (section) =>
        `<section id="${section.id}"><h2>${escapeHtml(section.title)}</h2>${section.paragraphs.map((text) => `<p>${escapeHtml(text)}</p>`).join("")}</section>`,
    )
    .join("")}</main>`;
  return {
    head: {
      title: p.title,
      description: p.description,
      canonical: url,
      image: `${origin}/icons/icon-512.png`,
      largeImage: false,
      noindex: false,
      structured: [
        breadcrumbs([
          { name: HOME_NAME, url: `${origin}/` },
          { name: p.heading, url },
        ]),
      ],
    },
    body,
  };
}

/**
 * The terms and privacy pages (task LEGAL-1) stay out of search results until the build publishes them
 * (`VITE_LEGAL_PUBLISHED=true`): the app itself is served untouched, with an `X-Robots-Tag: noindex` header.
 */
export function isLegalPath(pathname) {
  const path = pathname.length > 1 ? pathname.replace(/\/$/, "") : pathname;
  return path === "/terms" || path === "/privacy";
}

/** The server-written head tags. Every value is escaped; JSON-LD goes through `jsonLd`. */
export function renderHead(head) {
  const property = (k, v) => `<meta property="${k}" content="${escapeHtml(v)}">`;
  const name = (k, v) => `<meta name="${k}" content="${escapeHtml(v)}">`;
  const lines = [
    `<link rel="canonical" href="${escapeHtml(head.canonical)}">`,
    `<link rel="alternate" hreflang="he-IL" href="${escapeHtml(head.canonical)}">`,
    `<link rel="alternate" hreflang="x-default" href="${escapeHtml(head.canonical)}">`,
    property("og:type", "website"),
    property("og:locale", "he_IL"),
    property("og:site_name", SITE_NAME),
    property("og:title", head.title),
    property("og:description", head.description),
    property("og:url", head.canonical),
    property("og:image", head.image),
    name("twitter:card", head.largeImage ? "summary_large_image" : "summary"),
    name("twitter:title", head.title),
    name("twitter:description", head.description),
    name("twitter:image", head.image),
  ];
  if (head.noindex) lines.push(name("robots", "noindex, follow"));
  for (const item of head.structured ?? []) lines.push(`<script type="application/ld+json">${jsonLd(item)}</script>`);
  return lines.join("\n    ");
}

/**
 * Writes the page into the app's index.html: the title and description replaced, the head tags added, and the body
 * inside the empty #root, which React replaces when the app starts. Returns null when the shell is not the app's.
 */
export function injectPage(indexHtml, page) {
  if (!/<div id="root"><\/div>/.test(indexHtml) || !/<\/head>/i.test(indexHtml)) return null;
  const head = page.head;
  let html = indexHtml
    .replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escapeHtml(head.title)}</title>`)
    .replace(
      /<meta\s+name="description"[^>]*>/i,
      () => `<meta name="description" content="${escapeHtml(head.description)}">`,
    );
  if (!/<title>/i.test(html)) html = html.replace(/<\/head>/i, () => `<title>${escapeHtml(head.title)}</title></head>`);
  return html
    .replace(/<\/head>/i, () => `  ${renderHead(head)}\n  </head>`)
    .replace('<div id="root"></div>', () => `<div id="root">${page.body}</div>`);
}

/** A page that does not exist: the app's shell with noindex, so the SPA still shows its own "not found". */
export function injectNotFound(indexHtml) {
  if (!/<\/head>/i.test(indexHtml)) return null;
  return indexHtml.replace(/<\/head>/i, () => `  <meta name="robots" content="noindex">\n  </head>`);
}

// Edge-cache lifetimes, in seconds. Picture and cover URLs in the API's JSON are signed for an hour, so nothing that
// carries one is kept longer than ten minutes. index.html itself is never cached here: its asset names change with
// every deploy.
export const TTL = {
  directory: 120,
  counts: 600,
  reference: 3600,
  business: 300,
  sitemap: 3600,
  robots: 86400,
};

/** A small JSON reader over the public API with the Cache API in front. Answers { status, body }. */
function apiReader({ apiBase, fetchFn, cache, waitUntil }) {
  return async function read(path, ttl) {
    const url = `${apiBase}${path}`;
    const key = new Request(url);
    if (cache) {
      const hit = await cache.match(key).catch(() => undefined);
      if (hit) return { status: 200, body: await hit.json() };
    }
    const response = await fetchFn(url, { headers: { accept: "application/json" } });
    if (response.status !== 200) return { status: response.status, body: null };
    const body = await response.json();
    if (cache) {
      const copy = new Response(JSON.stringify(body), {
        headers: { "content-type": "application/json", "cache-control": `public, max-age=${ttl}` },
      });
      waitUntil(cache.put(key, copy).catch(() => undefined));
    }
    return { status: 200, body };
  };
}

/**
 * Builds the page for an SEO route from the API. Answers { page } on success, { notFound: true } on the API's 404,
 * or null when the API failed (the visitor then gets the plain app).
 */
export async function buildSeoPage(route, origin, read) {
  const q = (params) => new URLSearchParams(params).toString();
  if (route.kind === "business") {
    const res = await read(`/api/v1/public/businesses/${encodeURIComponent(route.slug)}`, TTL.business);
    if (res.status === 404) return { notFound: true };
    if (res.status !== 200 || typeof res.body?.displayName !== "string") return null;
    return { page: businessPage({ origin, business: res.body }) };
  }
  const params =
    route.kind === "list" ? { trade: route.trade, city: route.city, limit: "20" } : { trade: route.trade, limit: "20" };
  const [list, counts, cities] = await Promise.all([
    read(`/api/v1/public/directory?${q(params)}`, TTL.directory),
    read("/api/v1/public/directory/counts", TTL.counts).catch(() => ({ status: 0, body: null })),
    route.kind === "trade"
      ? read("/api/v1/public/cities", TTL.reference).catch(() => ({ status: 0, body: null }))
      : Promise.resolve({ status: 0, body: null }),
  ]);
  if (list.status === 404) return { notFound: true };
  if (list.status !== 200 || !list.body?.trade || !Array.isArray(list.body.items)) return null;
  const { trade, city } = list.body;
  const pairs = Array.isArray(counts.body?.items) ? counts.body.items.filter((c) => c.trade === trade.slug) : null;
  let count = null;
  if (pairs) {
    count = city
      ? (pairs.find((c) => c.city === city.slug)?.businesses ?? 0)
      : list.body.nextCursor
        ? null
        : list.body.items.length;
  }
  let cityLinks = [];
  if (!city && pairs && Array.isArray(cities.body?.items)) {
    const served = new Set(pairs.map((c) => c.city));
    cityLinks = cities.body.items.filter((c) => served.has(c.slug)).map((c) => ({ slug: c.slug, name: c.name }));
  }
  return {
    page: listPage({
      origin,
      trade,
      city: route.kind === "list" ? city : null,
      items: list.body.items,
      count,
      cityLinks,
    }),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// robots.txt and sitemaps
// ---------------------------------------------------------------------------------------------------------------------

/** Public pages are open; the signed-in screens and link targets are not (docs/54 section 5). */
export function renderRobots(origin) {
  return [
    "User-agent: *",
    "Allow: /",
    "Disallow: /me",
    "Disallow: /inbox",
    "Disallow: /login",
    "Disallow: /auth/",
    "Disallow: /invite",
    "Disallow: /join",
    "Disallow: /r",
    "Disallow: /search",
    "Disallow: /p/*/contact",
    "",
    `Sitemap: ${origin}/sitemap.xml`,
    "",
  ].join("\n");
}

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n';
const SITEMAP_NS = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';

export function renderSitemapIndex(origin) {
  const maps = ["places", "businesses"]
    .map((name) => `<sitemap><loc>${escapeHtml(`${origin}/sitemaps/${name}.xml`)}</loc></sitemap>`)
    .join("\n");
  return `${XML_HEAD}<sitemapindex ${SITEMAP_NS}>\n${maps}\n</sitemapindex>\n`;
}

export function renderUrlSet(urls) {
  return `${XML_HEAD}<urlset ${SITEMAP_NS}>\n${urls.map((u) => `<url><loc>${escapeHtml(u)}</loc></url>`).join("\n")}\n</urlset>\n`;
}

/**
 * The home page, the professionals' page, and the trade and city pairs with at least MIN_INDEXABLE_BUSINESSES listed
 * businesses (`/directory/counts`), each trade's landing page before its cities. A trade is listed when one of its
 * cities is: the counts do not say how many distinct businesses a trade has, and a pair's count is a safe lower bound.
 */
export function placeUrls(origin, counts) {
  const urls = [`${origin}/`, `${origin}/pros`, `${origin}/how-it-works`];
  const full = (c) => isPlace(c.trade) && PLACE_SLUG.test(c.city) && Number(c.businesses) >= MIN_INDEXABLE_BUSINESSES;
  const trades = [];
  for (const c of counts) if (full(c) && !trades.includes(c.trade)) trades.push(c.trade);
  for (const trade of trades) {
    urls.push(`${origin}/${trade}`);
    for (const c of counts) if (c.trade === trade && full(c)) urls.push(`${origin}/${trade}/${c.city}`);
  }
  return urls;
}

/**
 * At most this many pages of the slug list (1,000 slugs a page, so 40,000 businesses, under the sitemap protocol's
 * 50,000 URLs a file) inside the free plan's 50 subrequests. PERF-1: the slug list replaced paging the directory's
 * cards 50 at a time, which cost about 10 ms of the free plan's 10 ms CPU at 1,500 businesses (JSON of 47 KB a page).
 */
export const SITEMAP_MAX_PAGES = 40;
export const SITEMAP_PAGE_SIZE = 1000;

/** Every listed business's page, paging the slug list with its cursor. Null when the API failed. */
export async function businessUrls(origin, read) {
  const urls = [];
  let cursor = null;
  for (let page = 0; page < SITEMAP_MAX_PAGES; page++) {
    const params = new URLSearchParams({ limit: String(SITEMAP_PAGE_SIZE) });
    if (cursor) params.set("cursor", cursor);
    const res = await read(`/api/v1/public/directory/slugs?${params}`);
    if (res.status !== 200 || !Array.isArray(res.body?.items)) return null;
    for (const slug of res.body.items)
      if (typeof slug === "string" && BUSINESS_SLUG.test(slug)) urls.push(`${origin}/p/${slug}`);
    cursor = res.body.nextCursor;
    if (!cursor) break;
  }
  return urls;
}

/** Builds the body of /sitemap.xml or /sitemaps/<name>.xml, or null (unknown file, or the API failed). */
export async function buildSitemap(pathname, origin, read, readFresh) {
  if (pathname === "/sitemap.xml") return renderSitemapIndex(origin);
  if (pathname === "/sitemaps/places.xml") {
    const res = await read("/api/v1/public/directory/counts", TTL.counts);
    if (res.status !== 200 || !Array.isArray(res.body?.items)) return null;
    return renderUrlSet(placeUrls(origin, res.body.items));
  }
  if (pathname === "/sitemaps/businesses.xml") {
    const urls = await businessUrls(origin, readFresh);
    return urls ? renderUrlSet(urls) : null;
  }
  return null;
}

/** Headers for the worker's own text responses; Pages applies `_headers` to static files only (#541 SR-36). */
function textHeaders(contentType, maxAge) {
  return {
    "content-type": contentType,
    "cache-control": `public, max-age=${maxAge}`,
    "x-content-type-options": "nosniff",
    "strict-transport-security": "max-age=31536000",
  };
}

/** The app's shell response with new HTML: the asset's own headers (`_headers`, CSP included) kept. */
function htmlFrom(asset, html, status) {
  const headers = new Headers(asset.headers);
  headers.delete("content-length");
  headers.delete("etag");
  headers.set("content-type", "text/html; charset=utf-8");
  return new Response(html, { status, headers });
}

/** Serves an SEO page, or falls back to the static app untouched. */
async function serveSeo(request, env, route, origin, read) {
  const asset = await env.ASSETS.fetch(request);
  if (asset.status !== 200 || !(asset.headers.get("content-type") ?? "").includes("text/html")) return asset;
  const shell = await asset.clone().text();
  let built;
  try {
    built = await buildSeoPage(route, origin, read);
  } catch {
    return asset;
  }
  if (!built) return asset;
  const html = built.notFound ? injectNotFound(shell) : injectPage(shell, built.page);
  if (!html) return asset;
  return htmlFrom(asset, html, built.notFound ? 404 : 200);
}

/** Serves a page that needs no API read (the professionals' page), or falls back to the static app untouched. */
async function serveStatic(request, env, page) {
  const asset = await env.ASSETS.fetch(request);
  if (asset.status !== 200 || !(asset.headers.get("content-type") ?? "").includes("text/html")) return asset;
  const html = injectPage(await asset.clone().text(), page);
  return html ? htmlFrom(asset, html, 200) : asset;
}

/** True when `key` is a usable IndexNow key (8 to 128 letters, digits and hyphens) and not the build placeholder. */
export function isIndexNowKey(key) {
  return typeof key === "string" && /^[A-Za-z0-9-]{8,128}$/.test(key);
}

/** Serves a sitemap from the edge cache, building it on a miss. */
async function serveSitemap(request, url, read, readFresh, cache, waitUntil) {
  const key = new Request(url.origin + url.pathname);
  if (cache) {
    const hit = await cache.match(key).catch(() => undefined);
    if (hit) return hit;
  }
  const xml = await buildSitemap(url.pathname, url.origin, read, readFresh);
  if (xml === null) return null;
  const response = new Response(xml, {
    status: 200,
    headers: textHeaders("application/xml; charset=utf-8", TTL.sitemap),
  });
  if (cache) waitUntil(cache.put(key, response.clone()).catch(() => undefined));
  return response;
}

/** The Workers runtime's default edge cache; absent in Node and on hosts without the Cache API. */
const defaultCache = () => globalThis.caches?.default;

/**
 * The Pages worker. `apiBase` is the API origin; `fetchFn` and `cache` are injectable for tests.
 * SEO routes, the sitemaps and robots.txt are served here, and an old /s/ studio link is sent to its business page;
 * anything else, and any failure, is the static app untouched.
 */
export function createHandler({
  apiBase,
  indexNowKey = "",
  legalPublished = false,
  fetchFn = (...args) => fetch(...args),
  cache = defaultCache,
}) {
  const configured = Boolean(apiBase) && !apiBase.startsWith("__");
  const keyFile = isIndexNowKey(indexNowKey) ? `/${indexNowKey}.txt` : null;
  const base = configured ? apiBase.replace(/\/+$/, "") : "";
  return {
    async fetch(request, env, ctx) {
      const passthrough = () => env.ASSETS.fetch(request);
      if (request.method !== "GET") return passthrough();
      const url = new URL(request.url);

      if (url.pathname === "/robots.txt") {
        return new Response(renderRobots(url.origin), {
          status: 200,
          headers: textHeaders("text/plain; charset=utf-8", TTL.robots),
        });
      }
      if (keyFile && url.pathname === keyFile) {
        return new Response(indexNowKey, {
          status: 200,
          headers: textHeaders("text/plain; charset=utf-8", TTL.robots),
        });
      }
      if (url.pathname === "/pros" || url.pathname === "/pros/") {
        return serveStatic(request, env, prosPage({ origin: url.origin }));
      }
      if (url.pathname === "/how-it-works" || url.pathname === "/how-it-works/") {
        return serveStatic(request, env, howItWorksPage({ origin: url.origin }));
      }
      if (!legalPublished && isLegalPath(url.pathname)) {
        const response = await passthrough();
        const headers = new Headers(response.headers);
        headers.set("X-Robots-Tag", "noindex");
        return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
      }
      const moved = studioRedirect(url.pathname);
      if (moved) {
        return new Response(null, {
          status: 301,
          headers: { location: `${url.origin}${moved}`, "cache-control": "public, max-age=86400" },
        });
      }
      if (!configured) return passthrough();

      const edge = typeof cache === "function" ? cache() : cache;
      const waitUntil = (promise) => (ctx && typeof ctx.waitUntil === "function" ? ctx.waitUntil(promise) : promise);
      const read = apiReader({ apiBase: base, fetchFn, cache: edge, waitUntil });
      const readFresh = apiReader({ apiBase: base, fetchFn, cache: undefined, waitUntil });

      if (url.pathname === "/sitemap.xml" || url.pathname.startsWith("/sitemaps/")) {
        try {
          return (await serveSitemap(request, url, read, readFresh, edge, waitUntil)) ?? passthrough();
        } catch {
          return passthrough();
        }
      }

      const seo = seoRoute(url.pathname);
      if (seo) return serveSeo(request, env, seo, url.origin, read);

      return passthrough();
    },
  };
}

export default createHandler({
  apiBase: API_BASE,
  indexNowKey: INDEXNOW_KEY,
  legalPublished: LEGAL_PUBLISHED === "true",
});
