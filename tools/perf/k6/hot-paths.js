// PERF-1: the anonymous hot paths for k6 (https://k6.io), the same scenarios as tools/perf/run-load.mjs
// (docs/perf/load-test-2026-12.md). Not run in CI and not run by Claude: k6 is a separate binary the developer installs.
//
//   k6 run -e BASE=http://127.0.0.1:5590 --local-ips=127.0.0.2-127.0.0.250 tools/perf/k6/hot-paths.js
//
// --local-ips spreads the virtual users over loopback addresses (Linux), so the API's 120-a-minute limit per address
// (PublicRateLimitFilter) does not turn the run into a test of the limiter. Local stack only: the script refuses any
// BASE that is not loopback. Thresholds: p95 under 300 ms and under 1% failed requests on the local stack.
import http from "k6/http";
import { check } from "k6";
import { buildScenarios, weighted } from "../scenarios.mjs";

const BASE = (__ENV.BASE || "http://127.0.0.1:5590").replace(/\/+$/, "");
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(BASE)) throw new Error(`${BASE} is not loopback`);

export const options = {
  scenarios: {
    browse: { executor: "constant-vus", vus: Number(__ENV.VUS || 16), duration: __ENV.DURATION || "30s" },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<300"],
  },
  summaryTrendStats: ["med", "p(95)", "p(99)", "max"],
};

/** Reads what the database holds once: trades, cities and up to 3,000 listed slugs. */
export function setup() {
  const get = (path) => http.get(`${BASE}${path}`).json();
  const trades = get("/api/v1/public/trades").items.map((t) => t.slug);
  const cities = get("/api/v1/public/cities").items.map((c) => c.slug);
  const slugs = [];
  let cursor = null;
  for (let page = 0; page < 3; page++) {
    const body = get(`/api/v1/public/directory/slugs?limit=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    slugs.push(...body.items);
    cursor = body.nextCursor;
    if (!cursor) break;
  }
  return { trades, cities, slugs, bigSlug: slugs.find((s) => /^perf-0+1$/.test(s)) || slugs[0] };
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

export default function (data) {
  const scenario = weighted(buildScenarios(data), Math.random);
  const res = http.get(`${BASE}${scenario.path(pick)}`, { tags: { name: scenario.name } });
  check(res, { "200": (r) => r.status === 200 });
}
