#!/usr/bin/env node
/**
 * PERF-1 load runner (docs/perf/load-test-2026-12.md): a closed-loop load on the anonymous hot paths of a LOCAL API,
 * with no dependency (node:http only). k6/hot-paths.js runs the same scenarios where k6 is installed.
 *
 *   node tools/perf/run-load.mjs --base http://127.0.0.1:5590 [--target api|worker|both] [--seconds 30]
 *        [--concurrency 16] [--ips 200] [--worker-cache off|memory] [--json out.json]
 *
 * --target api     the public API routes (scenarios.mjs buildScenarios)
 * --target worker  the Cloudflare Pages worker's SEO routes, run in-process as plain functions (createHandler from
 *                  apps/client-web/public/_worker.js) against the same API; env.ASSETS answers a stub index.html.
 *                  --worker-cache memory gives the worker a Map-backed Cache API, as the edge has; off (default)
 *                  sends every read to the API, the worst case of a cold edge.
 *
 * The API limits each caller address to 120 public requests a minute (PublicRateLimitFilter). Locally every request
 * comes from loopback, so the runner spreads its connections over --ips loopback addresses (127.0.0.2 and up; Linux
 * routes all of 127/8 to lo) to measure the API, not the limiter. 429s are still counted and reported.
 *
 * Refuses any base that is not loopback: it is for the local perf stack only, never dev or production.
 */
import http from "node:http";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { buildScenarios, buildWorkerScenarios, percentile, weighted } from "./scenarios.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : fallback;
};
const base = new URL(flag("--base", "http://127.0.0.1:5590"));
const target = flag("--target", "api");
const seconds = Number(flag("--seconds", "30"));
const concurrency = Number(flag("--concurrency", "16"));
const ipCount = Number(flag("--ips", "200"));
const workerCache = flag("--worker-cache", "off");
const jsonOut = flag("--json", null);

if (!["127.0.0.1", "localhost", "[::1]"].includes(base.hostname)) {
  console.error(`✗ ${base.hostname} is not loopback: run-load.mjs is for the local perf stack only`);
  process.exit(2);
}

// One keep-alive agent per loopback source address, so the per-address limiter sees many callers.
const agents = Array.from({ length: Math.max(1, ipCount) }, (_, i) => {
  const localAddress = ipCount > 0 ? `127.0.${Math.floor(i / 250)}.${(i % 250) + 2}` : undefined;
  return new http.Agent({ keepAlive: true, maxSockets: 4, localAddress });
});
let nextAgent = 0;

/** GET over node:http; answers { status, body, ms }. */
function get(path) {
  const agent = agents[nextAgent++ % agents.length];
  const started = performance.now();
  return new Promise((resolve) => {
    const req = http.request(
      { host: "127.0.0.1", port: base.port, path, method: "GET", agent, headers: { accept: "application/json" } },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () =>
          resolve({ status: res.statusCode, body: Buffer.concat(chunks), ms: performance.now() - started }),
        );
      },
    );
    req.on("error", () => resolve({ status: 0, body: Buffer.alloc(0), ms: performance.now() - started }));
    req.setTimeout(30_000, () => req.destroy());
    req.end();
  });
}

async function getJson(path) {
  const res = await get(path);
  if (res.status !== 200) throw new Error(`${path}: HTTP ${res.status}`);
  return JSON.parse(res.body.toString("utf8"));
}

/** What the database holds: trade and city slugs from reference data, business slugs from paging the directory. */
async function discover() {
  const trades = (await getJson("/api/v1/public/trades")).items.map((t) => t.slug);
  const cities = (await getJson("/api/v1/public/cities")).items.map((c) => c.slug);
  const slugs = [];
  let cursor = null;
  for (let page = 0; page < 60; page++) {
    const q = `/api/v1/public/directory?limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const body = await getJson(q);
    slugs.push(...body.items.map((i) => i.slug));
    cursor = body.nextCursor;
    if (!cursor) break;
  }
  const bigSlug = slugs.find((s) => /^perf-0+1$/.test(s)) ?? slugs[0];
  return { trades, cities, slugs, bigSlug };
}

const random = Math.random;
const pick = (list) => list[Math.floor(random() * list.length)];

/** The worker's handler, in-process, reading the local API through the same agents. */
async function workerTarget() {
  const mod = await import(pathToFileURL(join(here, "..", "..", "apps", "client-web", "public", "_worker.js")).href);
  const store = new Map();
  const cache =
    workerCache === "memory"
      ? {
          match: async (req) => {
            const hit = store.get(req.url);
            return hit && hit.expires > Date.now() ? new Response(hit.body, { status: 200 }) : undefined;
          },
          put: async (req, res) => {
            const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get("cache-control") ?? "")?.[1] ?? 0);
            store.set(req.url, { body: await res.text(), expires: Date.now() + maxAge * 1000 });
          },
        }
      : undefined;
  const fetchFn = async (url) => {
    const u = new URL(url);
    const res = await get(u.pathname + u.search);
    return new Response(res.status === 0 ? null : res.body, { status: res.status === 0 ? 502 : res.status });
  };
  const handler = mod.createHandler({ apiBase: base.origin, fetchFn, cache });
  const indexHtml =
    '<!doctype html><html lang="he" dir="rtl"><head><title>ProMarket</title></head><body><div id="root"></div></body></html>';
  const env = { ASSETS: { fetch: async () => new Response(indexHtml, { headers: { "content-type": "text/html" } }) } };
  return async (path) => {
    const started = performance.now();
    try {
      const res = await handler.fetch(new Request(`https://promarket.test${path}`), env, { waitUntil: () => {} });
      await res.arrayBuffer();
      return { status: res.status, ms: performance.now() - started };
    } catch {
      return { status: 0, ms: performance.now() - started };
    }
  };
}

async function runPhase(label, scenarios, call) {
  const stats = new Map(scenarios.map((s) => [s.name, { ms: [], errors: 0, limited: 0, statuses: {} }]));
  const deadline = Date.now() + seconds * 1000;
  let total = 0;
  const startedAt = performance.now();
  async function vu() {
    while (Date.now() < deadline) {
      const s = weighted(scenarios, random);
      const res = await call(s);
      const st = stats.get(s.name);
      st.ms.push(res.ms);
      st.statuses[res.status] = (st.statuses[res.status] ?? 0) + 1;
      if (res.status === 429) st.limited++;
      else if (res.status === 0 || res.status >= 500) st.errors++;
      total++;
    }
  }
  await Promise.all(Array.from({ length: concurrency }, vu));
  const elapsed = (performance.now() - startedAt) / 1000;
  const rows = [];
  const all = [];
  for (const [name, st] of stats) {
    st.ms.sort((a, b) => a - b);
    all.push(...st.ms);
    rows.push(row(name, st.ms, st.errors, st.limited, st.statuses, elapsed));
  }
  all.sort((a, b) => a - b);
  const errors = [...stats.values()].reduce((n, s) => n + s.errors, 0);
  const limited = [...stats.values()].reduce((n, s) => n + s.limited, 0);
  rows.push(row("ALL", all, errors, limited, {}, elapsed));
  console.log(`\n${label}: ${total} requests in ${elapsed.toFixed(1)} s, concurrency ${concurrency}`);
  console.table(
    rows.map((r) => ({
      scenario: r.name,
      n: r.n,
      rps: r.rps,
      p50: r.p50,
      p95: r.p95,
      p99: r.p99,
      max: r.max,
      "5xx/err": r.errors,
      "rate-limited": r.limited,
    })),
  );
  return { label, seconds: elapsed, concurrency, rows };
}

function row(name, ms, errors, limited, statuses, elapsed) {
  const f = (v) => (v == null ? null : Math.round(v * 10) / 10);
  return {
    name,
    n: ms.length,
    rps: Math.round((ms.length / elapsed) * 10) / 10,
    p50: f(percentile(ms, 50)),
    p95: f(percentile(ms, 95)),
    p99: f(percentile(ms, 99)),
    max: f(ms[ms.length - 1]),
    errors,
    limited,
    statuses,
  };
}

const data = await discover();
console.log(
  `Data: ${data.trades.length} trades, ${data.cities.length} cities, ${data.slugs.length} listed businesses (big: ${data.bigSlug})`,
);
const results = [];

if (target === "api" || target === "both") {
  const cursors = new Map();
  const scenarios = buildScenarios(data, (key) => cursors.get(key) ?? null);
  // Warm-up: JIT, connection pools, and one first page per pair for the page-2 scenario's cursors.
  for (const t of data.trades)
    for (const c of data.cities) {
      const res = await get(`/api/v1/public/directory?trade=${t}&city=${c}&limit=20`);
      if (res.status === 200) {
        const next = JSON.parse(res.body.toString("utf8")).nextCursor;
        if (next) cursors.set(`${t}|${c}`, next);
      }
    }
  for (let i = 0; i < 200; i++) await get(weighted(scenarios, random).path(pick));
  results.push(await runPhase("API", scenarios, (s) => get(s.path(pick))));
}

if (target === "worker" || target === "both") {
  const call = await workerTarget();
  const scenarios = buildWorkerScenarios(data);
  for (let i = 0; i < 50; i++) await call(weighted(scenarios, random).path(pick));
  results.push(await runPhase(`SEO worker (edge cache ${workerCache})`, scenarios, (s) => call(s.path(pick))));
}

if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ at: new Date().toISOString(), data: { ...data, slugs: data.slugs.length }, results }, null, 2));
for (const a of agents) a.destroy();
