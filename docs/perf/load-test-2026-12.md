# Load test of the anonymous hot paths, December 2026 (PERF-1)

> **Status:** run on 2026-12-25 on the local stack, before any ProMarket environment exists (docs/58 task E-1).
> Fake data only. The numbers compare before and after on one machine; they are not Lambda or Neon numbers.

## 1. What was measured

The routes a visitor or a crawler reaches without signing in:

| Scenario | Route | Weight |
|---|---|---|
| directory: trade + city | `GET /api/v1/public/directory?trade=&city=&limit=20` | 30 |
| directory: page 2 | the same with the first page's `cursor` | 10 |
| directory: trade only | `?trade=&limit=20` | 5 |
| directory: free text | `?trade=&q=שירות&limit=20` (a word in nearly every page: the worst case) | 5 |
| counts | `GET /api/v1/public/directory/counts` | 5 |
| business page | `GET /api/v1/public/businesses/{slug}` | 25 |
| reviews list | `GET /api/v1/public/businesses/{slug}/reviews?limit=10` | 15 |
| reviews list, large | the same for the business with 1,967 published reviews | 5 |
| SEO worker | `/<trade>/<city>`, `/<trade>`, `/p/<slug>`, `/sitemap.xml`, `/sitemaps/places.xml`, `/sitemaps/businesses.xml`, run in-process as plain functions (`createHandler` of `apps/client-web/public/_worker.js`) against the same API | 40/10/40/2/3/5 |

## 2. How to run it

```bash
# 1. A separate database (the seed refuses any database whose name does not end in _perf)
DATABASE_NAME=promarket_perf ... dotnet run -c Release --project backend/ProMarket.DatabaseMigrator   # with the two demo seeds, as dev:all
psql "postgresql://postgres:postgres@127.0.0.1:5432/promarket_perf" -v ON_ERROR_STOP=1 \
     -c "SET promarket.allow_demo_seed = 'on'" -f tools/perf/seed-perf.sql          # -v businesses=20000 for the 10x set
# 2. The API in Release on that database (port 5590), as tools/local/dev-all.mjs starts it
# 3. The load
node tools/perf/run-load.mjs --base http://127.0.0.1:5590 --target api --seconds 30 --concurrency 16
node tools/perf/run-load.mjs --base http://127.0.0.1:5590 --target worker [--worker-cache memory]
node tools/perf/worker-cpu.mjs --base http://127.0.0.1:5590      # the worker's CPU per route
k6 run -e BASE=http://127.0.0.1:5590 --local-ips=127.0.0.2-127.0.0.250 tools/perf/k6/hot-paths.js   # if k6 is installed
```

- `tools/perf/seed-perf.sql`: 2,000 fake businesses (about 5% not public: unlisted, suspended, lapsed; a third of
  those keep a stale directory row, as between a change and the daily rebuild), 16 extra fake cities (3 trades x 20
  cities), 20,000 reviews (10% on `perf-0001`), 50,000 inquiries with 91,667 messages, 5,000 fake customer accounts
  (`@example.invalid`). 17 seconds; 99 MB.
- `tools/perf/run-load.mjs`: closed loop, no dependencies. The API limits public reads to 120 a minute per address
  (`PublicRateLimitFilter`), so the runner spreads its connections over 200 loopback addresses; without that it
  measures the limiter. It refuses any non-loopback base.
- `tools/perf/k6/hot-paths.js`: the same scenarios for k6. **Not run here**: k6 is a binary download, which needs the
  owner's go-ahead in this environment. The Node runner is what produced the numbers below.

**The machine:** 2 vCPU (Xeon 2.1 GHz) shared with three or four other agents building and testing (load average 8
to 10 during the runs), with PostgreSQL 18, the API and the load generator on the same box. Every number is
therefore inflated by CPU contention and noisy from run to run (about +-15%). Compare the shapes, the query plans and
the large differences; do not read the milliseconds as production latency.

## 3. Database: plans and slow queries

Found with `auto_explain` on the perf database only (`log_min_duration = 10ms`, per-database settings, removed after),
and `EXPLAIN (ANALYZE)` on both data sets: 2,000 businesses (1,477 listed) and a 10x set (20,000 businesses, 15,450
listed, 43,485 trade and city rows).

| Query | 2,000 businesses | 20,000 businesses | Plan |
|---|---|---|---|
| search, trade + city | 1.5 ms (+3.6 ms planning) | 3.7 ms (+3.5) | walks `ix_directory_entries_rank` and stops at the limit; the live test is 3 index probes a row |
| search, trade only / no filter (sitemap paging) | < 1 ms | 0.8 ms | same |
| search, sparse trade + city pair | | 7.6 ms | walks 391 entries to find 21 |
| search, free text, common word | 0.45 ms unloaded, 59 ms average under load | 0.6 ms | |
| search, free text, rare word | | **39 ms** | sequential scan with ILIKE on every row |
| counts, before | 9.2 ms (+17 ms planning) | **88 ms** (+9.5) | joins the entries, the businesses and the organizations on every membership row |
| counts, after (this PR) | 7.2 ms (+2.6 ms planning) | **56 ms** (+2.0) | groups the membership rows by id first, names the 60 pairs at the end; identical result (checked by hash on both sets) |
| reviews page, 1,967 reviews | 0.03 ms | | `ix_reviews_public`, limit |
| rating view, 1,967 reviews | 1.7 ms | | aggregates the business's published reviews on every page view |
| slug list page of 1,000 (new) | | 19 ms (+13 planning) | `directory_entries_slug_key`, limit |

Under load, 592 statements took 10 ms or more in 20 s: 424 searches (free text averaged 59 ms, the rest 14 to 16 ms,
all CPU contention around a plan that takes 1 to 2 ms alone) and 157 counts (23 ms average). No missing index was
found: every hot query uses an index and stops at its limit, so **no migration** (0164 stays unused). Two queries
grow with the number of businesses and are the ones to watch:

- **Free text with a rare word**: 39 ms at 20,000 businesses, linear. The fix when it matters (about 10,000 listed
  businesses, or the search's p95 over 100 ms on dev) is a trigram index: `CREATE EXTENSION pg_trgm` (available on
  Neon) and a GIN index on `display_name` and `summary`, in a migration of its own.
- **Counts**: rewritten here (88 to 56 ms at 20,000). It is cached for 60 s by browsers and 600 s by the edge
  worker, so it runs a few times a minute at most.

Planning takes longer than execution for every small query (2 to 4 ms against under 1 ms). See section 6.

## 4. Before and after

### API, 30 s, 16 concurrent clients, 2,000 businesses

| Scenario | Before p50 / p95 / p99 (ms) | After p50 / p95 / p99 (ms) | After + auto-prepare (experiment, not in this PR) |
|---|---|---|---|
| directory: trade + city | 62 / 106 / 136 | 69 / 114 / 137 | 63 / 117 / 143 |
| directory: page 2 | 62 / 107 / 148 | 69 / 118 / 136 | 58 / 107 / 144 |
| directory: free text | 111 / 185 / 337 | 115 / 181 / 207 | 101 / 172 / 203 |
| counts | **83 / 121 / 150** | **57 / 105 / 125** | 47 / 86 / 103 |
| business page | 60 / 108 / 142 | 69 / 119 / 144 | 42 / 99 / 131 |
| reviews list | 44 / 85 / 106 | 50 / 98 / 128 | 35 / 81 / 106 |
| reviews list, 1,967 reviews | 47 / 87 / 111 | 58 / 96 / 125 | 42 / 91 / 116 |
| **all** | **244 req/s, 60 / 115 / 159** | **229 req/s, 66 / 121 / 158** | **281 req/s, 52 / 113 / 154** |
| errors (5xx, network) / 429 | 0 / 0 | 0 / 0 | 0 / 0 |

The machine was busier during the "after" run (load average 10.5 against 8); counts improved against that trend,
the rest moved with the machine. Unloaded, one request at a time: counts 15 to 31 ms before, 11 to 21 ms after; the
other routes 5 to 25 ms, free text 25 to 50 ms.

### SEO worker, 20 s, 16 concurrent

| Route | Before, cold edge (no cache) p50 / p95 | After, cold edge p50 / p95 | CPU per request p50 / max, before → after |
|---|---|---|---|
| `/sitemaps/businesses.xml` | **4,912 / 5,483 ms** | **160 / 241 ms** | **9.8 / 17.6 ms → 1.3 / 2.8 ms** |
| `/<trade>/<city>` | 186 / 283 | 110 / 166 | 1.0 / 3.4 (unchanged) |
| `/p/<slug>` | 171 / 267 | 97 / 156 | 0.2 / 1.8 (unchanged) |
| `/sitemaps/places.xml` | 178 / 335 | 88 / 146 | 0.2 / 0.5 |
| all | 41 req/s | 149 req/s | |

With a warm edge cache (in-memory stand-in for `caches.default`) the worker served 1,387 req/s before and 2,520 after,
p50 under 1 ms for every route.

**Finding: the business sitemap was at the Workers Free plan's CPU limit.** It paged the directory's cards 50 at a
time (30 sequential API reads of 47 KB of JSON at 1,477 businesses) and spent about 10 ms of CPU, the Free plan's limit
per request, parsing them; at the 2,000-business cap it would have failed. **Fix:** `GET
/api/v1/public/directory/slugs` answers slugs only, 1,000 a page in slug order (same live test as the search, public
slugs only, `max-age=60`), and the worker reads it instead: 2 reads instead of 30, about 1 ms of CPU, and room for
40,000 businesses inside the 50 subrequests (was 2,000).

## 5. Lambda and Neon

- **Where the time goes on Lambda.** Each public read is one transaction of 1 to 6 sequential statements (the business
  page runs 6: page, trades, cities, prices, pictures, rating). Every statement is a round trip to the Neon pooler, so
  Neon must stay in the Lambda's region (eu-central-1, as configured): at 1 to 2 ms a round trip the business page
  spends about 10 ms on the network; across regions it would be ten times more.
- **Cold starts.** The API already records its cold-start timeline (`ColdStart`, P-1) and development logs Lambda's
  REPORT lines (init time, duration). A cold start adds the .NET init, the SSM reads for the database passwords and
  the first connection's TLS handshake to the pooler. Separately, Neon's Free plan scales the compute to zero after
  five idle minutes, and the first query after that waits for the compute to start. Read both from dev's logs once
  E-1 exists; the edge cache (directory 120 s, counts 600 s, business 300 s, sitemaps 3600 s) keeps most crawler
  traffic away from both.
- **Connection pooling.** Lambda serves one request at a time per instance; the API keeps at most 5 connections per
  role (`ConfiguredDataSourceProvider`), so reserved concurrency 50 in production means at most 500 client
  connections to the pooler, far under its 10,000. PgBouncer in transaction mode shares a few server connections among
  them; the API sets tenant context per transaction only, which this mode needs. Nothing to change.
- **Planning cost and prepared statements (owner decision, not in this PR).** Planning took 2 to 4 ms per small query
  against under 1 ms of execution. Npgsql's automatic preparation (`Max Auto Prepare=50;Auto Prepare Min Usages=2` on
  the connection string) raised local throughput from 229 to 281 req/s and cut the business page's p50 from 69 to 42 ms.
  It relies on the pooler tracking protocol-level prepared statements, which Neon's PgBouncer supports; it must be
  verified on dev before production (a prepared statement that the pooler does not track fails with "prepared
  statement does not exist"). Suggested as a follow-up task once dev exists.
- **Compute.** Every request that reaches the API keeps Neon's compute awake; the edge cache and the 60 s browser cache
  are what keep the Free plan's compute hours inside the tripwire (ADR-0022, `NeonFreeLimitPercent`).

## 6. Changes in this PR

- `PublicDirectory.CountsSql`: groups by id first (section 3).
- `GET /api/v1/public/directory/slugs` and the worker's business sitemap on it (section 4).
- Request logging: the four ASP.NET Core Information lines a request ("Executing endpoint", "Setting HTTP status
  code", "Writing value of type", "Executed endpoint") are now Warning-only; with Serilog's own request line that was
  about 2.5 KB of log a request (estimated from the lines' lengths), now 0.56 KB measured (3.9 MB for 6,872 requests
  in the after run). CloudWatch Logs
  ingestion is free for 5 GB a month.
- Observability (docs/19 section 6): business events on the request line, metric filters, dashboard row, the apps'
  error reporter.

## 7. Open items

- Run k6 (or the Node runner) against dev once it exists, with the cold-start and Neon wake-up timeline (E-1).
- Owner: turn on Npgsql auto-prepare after a dev check (section 5).
- At about 10,000 listed businesses: the trigram index for free text (section 3).
