// The anonymous hot paths of PERF-1 (docs/perf/load-test-2026-12.md), shared by the Node runner (run-load.mjs) and
// the k6 script (k6/hot-paths.js). Plain ES module with no imports, so both runtimes load it.
//
// A scenario is { name, weight, path(pick) }: `pick(list)` chooses one element at random, `path` answers the request
// path. Weights follow the expected mix of a customer visit: search a trade in a city, page once, open a business and
// its reviews; counts and reference data are mostly served from the edge cache and the browser.

/**
 * @param {{ trades: string[], cities: string[], slugs: string[], bigSlug?: string }} data what the database holds
 * @param {(cursorKey: string) => string | null} [cursorOf] the last next-cursor seen for a trade|city pair, if any
 */
export function buildScenarios(data, cursorOf = () => null) {
  const { trades, cities, slugs } = data;
  const bigSlug = data.bigSlug ?? slugs[0];
  return [
    {
      name: "directory: trade+city",
      weight: 30,
      path: (pick) => `/api/v1/public/directory?trade=${pick(trades)}&city=${pick(cities)}&limit=20`,
    },
    {
      name: "directory: trade+city page 2",
      weight: 10,
      path: (pick) => {
        const trade = pick(trades);
        const city = pick(cities);
        const cursor = cursorOf(`${trade}|${city}`);
        const tail = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
        return `/api/v1/public/directory?trade=${trade}&city=${city}&limit=20${tail}`;
      },
      cursorKey: true,
    },
    {
      name: "directory: trade only",
      weight: 5,
      path: (pick) => `/api/v1/public/directory?trade=${pick(trades)}&limit=20`,
    },
    {
      name: "directory: free text",
      weight: 5,
      path: (pick) => `/api/v1/public/directory?trade=${pick(trades)}&q=${encodeURIComponent("שירות")}&limit=20`,
    },
    { name: "directory/counts", weight: 5, path: () => "/api/v1/public/directory/counts" },
    { name: "business page", weight: 25, path: (pick) => `/api/v1/public/businesses/${pick(slugs)}` },
    { name: "reviews list", weight: 15, path: (pick) => `/api/v1/public/businesses/${pick(slugs)}/reviews?limit=10` },
    {
      name: "reviews list (2,000-review business)",
      weight: 5,
      path: () => `/api/v1/public/businesses/${bigSlug}/reviews?limit=10`,
    },
  ];
}

/** The SEO worker's routes (apps/client-web/public/_worker.js), as paths on the customer app's origin. */
export function buildWorkerScenarios(data) {
  const { trades, cities, slugs } = data;
  return [
    { name: "seo: /<trade>/<city>", weight: 40, path: (pick) => `/${pick(trades)}/${pick(cities)}` },
    { name: "seo: /<trade>", weight: 10, path: (pick) => `/${pick(trades)}` },
    { name: "seo: /p/<slug>", weight: 40, path: (pick) => `/p/${pick(slugs)}` },
    { name: "seo: /sitemap.xml", weight: 2, path: () => "/sitemap.xml" },
    { name: "seo: /sitemaps/places.xml", weight: 3, path: () => "/sitemaps/places.xml" },
    { name: "seo: /sitemaps/businesses.xml", weight: 5, path: () => "/sitemaps/businesses.xml" },
  ];
}

/** Picks a scenario by weight; `random` answers [0, 1). */
export function weighted(scenarios, random) {
  const total = scenarios.reduce((sum, s) => sum + s.weight, 0);
  let roll = random() * total;
  for (const s of scenarios) {
    roll -= s.weight;
    if (roll < 0) return s;
  }
  return scenarios[scenarios.length - 1];
}

/** The q-th percentile (0..100) of an ascending array of numbers, nearest rank; null when empty. */
export function percentile(sorted, q) {
  if (sorted.length === 0) return null;
  const rank = Math.ceil((q / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1];
}
