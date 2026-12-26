#!/usr/bin/env node
/**
 * PERF-1: the CPU time the SEO worker (apps/client-web/public/_worker.js) spends per route, against the Cloudflare
 * Workers Free plan's limit of 10 ms CPU per request (docs/perf/load-test-2026-12.md). Network waits do not count
 * there, so the API's answers are read once from the local perf API, kept in memory, and replayed: what is left is
 * the worker's own work (JSON parsing, rendering, escaping).
 *
 *   node tools/perf/worker-cpu.mjs --base http://127.0.0.1:5590 [--samples 20]
 *
 * Node on a laptop is not workerd on Cloudflare's machines; treat the numbers as an order of magnitude.
 */
import http from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { percentile } from "./scenarios.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : fallback;
};
const base = new URL(flag("--base", "http://127.0.0.1:5590"));
const samples = Number(flag("--samples", "20"));
if (!["127.0.0.1", "localhost"].includes(base.hostname)) {
  console.error(`✗ ${base.hostname} is not loopback: worker-cpu.mjs is for the local perf stack only`);
  process.exit(2);
}

let n = 0;
/** One GET from a rotating loopback address (the API limits 120 public requests a minute per address). */
function get(path) {
  const localAddress = `127.0.2.${(n++ % 200) + 2}`;
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: base.port, path, localAddress }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.end();
  });
}

const recorded = new Map();
async function fetchFn(url) {
  const u = new URL(url);
  const key = u.pathname + u.search;
  if (!recorded.has(key)) recorded.set(key, await get(key));
  const res = recorded.get(key);
  return new Response(res.body, { status: res.status });
}

const mod = await import(pathToFileURL(join(here, "..", "..", "apps", "client-web", "public", "_worker.js")).href);
const handler = mod.createHandler({ apiBase: base.origin, fetchFn, cache: undefined });
const indexHtml =
  '<!doctype html><html lang="he" dir="rtl"><head><title>ProMarket</title></head><body><div id="root"></div></body></html>';
const env = { ASSETS: { fetch: async () => new Response(indexHtml, { headers: { "content-type": "text/html" } }) } };

const trades = JSON.parse((await get("/api/v1/public/trades")).body).items.map((t) => t.slug);
const cities = JSON.parse((await get("/api/v1/public/cities")).body).items.map((c) => c.slug);
const firstPage = JSON.parse((await get("/api/v1/public/directory?limit=50")).body).items.map((i) => i.slug);

const routes = {
  "/<trade>/<city>": Array.from({ length: samples }, (_, i) => `/${trades[i % trades.length]}/${cities[i % cities.length]}`),
  "/<trade>": trades.map((t) => `/${t}`),
  "/p/<slug>": firstPage.slice(0, samples).map((s) => `/p/${s}`),
  "/sitemaps/places.xml": ["/sitemaps/places.xml"],
  "/sitemaps/businesses.xml": ["/sitemaps/businesses.xml"],
};

const call = (path) => handler.fetch(new Request(`https://promarket.test${path}`), env, { waitUntil: () => {} });
const rows = [];
for (const [route, paths] of Object.entries(routes)) {
  for (const path of paths) await (await call(path)).arrayBuffer(); // record the API answers, warm the JIT
  const cpu = [];
  for (let round = 0; round < 3; round++) {
    for (const path of paths) {
      const before = process.cpuUsage();
      const res = await call(path);
      const bytes = (await res.arrayBuffer()).byteLength;
      const used = process.cpuUsage(before);
      cpu.push((used.user + used.system) / 1000);
      if (res.status !== 200 && res.status !== 404) console.warn(`${path}: HTTP ${res.status} (${bytes} bytes)`);
    }
  }
  cpu.sort((a, b) => a - b);
  rows.push({ route, samples: cpu.length, "cpu p50 ms": round(percentile(cpu, 50)), "cpu max ms": round(cpu.at(-1)) });
}
const apiReads = [...recorded.keys()].filter((k) => /^\/api\/v1\/public\/directory(\/slugs)?\?limit=(50|1000)/.test(k)).length;
console.log(`Worker CPU per request (Free plan limit: 10 ms). The business sitemap read ${apiReads} API pages.`);
console.table(rows);

function round(v) {
  return Math.round(v * 100) / 100;
}
