// node --test tools/perf/scenarios.test.mjs: the PERF-1 scenario helpers (docs/perf/load-test-2026-12.md).
import assert from "node:assert/strict";
import { test } from "node:test";

import { buildScenarios, buildWorkerScenarios, percentile, weighted } from "./scenarios.mjs";

const data = { trades: ["t1"], cities: ["c1"], slugs: ["perf-0001", "perf-0002"] };

test("percentile is nearest rank, null on empty", () => {
  const sorted = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  assert.equal(percentile(sorted, 50), 5);
  assert.equal(percentile(sorted, 95), 10);
  assert.equal(percentile(sorted, 99), 10);
  assert.equal(percentile([7], 50), 7);
  assert.equal(percentile([], 50), null);
});

test("weighted picks by weight across the whole range", () => {
  const scenarios = [
    { name: "a", weight: 1 },
    { name: "b", weight: 3 },
  ];
  assert.equal(weighted(scenarios, () => 0).name, "a");
  assert.equal(weighted(scenarios, () => 0.24).name, "a");
  assert.equal(weighted(scenarios, () => 0.26).name, "b");
  assert.equal(weighted(scenarios, () => 0.999).name, "b");
});

test("the API scenarios are anonymous public reads; page 2 uses the cursor when there is one", () => {
  const scenarios = buildScenarios(data, (key) => (key === "t1|c1" ? "abc" : null));
  for (const s of scenarios) assert.match(s.path(() => "t1"), /^\/api\/v1\/public\//);
  const page2 = scenarios.find((s) => s.name.includes("page 2"));
  assert.match(page2.path((list) => list[0]), /cursor=abc$/);
  const big = scenarios.find((s) => s.name.includes("2,000"));
  assert.equal(big.path(), "/api/v1/public/businesses/perf-0001/reviews?limit=10");
});

test("the worker scenarios are the SEO routes", () => {
  const paths = buildWorkerScenarios(data).map((s) => s.path((list) => list[0]));
  assert.deepEqual(paths, ["/t1/c1", "/t1", "/p/perf-0001", "/sitemap.xml", "/sitemaps/places.xml", "/sitemaps/businesses.xml"]);
});
