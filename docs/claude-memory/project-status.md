# Project status

Updated 2026-12-24.

## In one paragraph

The repository was created on 2026-12-24 from a one-time copy of Tempo at `605099b` (2026-12-14), renamed to
ProMarket. The studio vertical is still in the code and leaves in the steps of `docs/57_Studio_Removal_Plan.md`.
The ProMarket specification is docs 50 to 58. No environment exists yet: `infrastructure/config` holds placeholders
and `deploy-development.yml` runs by hand only (docs/58 task E-1).

## Verified on 2026-12-24 (in the cloud workspace, before the first push)

- `pnpm install --frozen-lockfile`, infrastructure type-check and its 254 unit tests: green.
- Frontend: `check:generated`, build, test and lint of every workspace except e2e: green.
- .NET: not built locally (no SDK in the workspace); the first PR's CI job "Backend (.NET)" is the check.

## In progress

- M-1 (PR #7, 2026-12-24): migration `0045_marketplace.sql` (trades, cities, businesses keyed by `organization_id` with RLS; launch trades and Sharon cities seeded), public trades/cities routes and the owner's business page, trades and cities routes; public page by slug is M-2.
- M-2 (2026-12-24): `GET /api/v1/public/businesses/{slug}` (anonymous, platform role; published = stored R-1 `listed` rechecked at read time: organization active, approved, live subscription; unknown and unpublished are the same 404 `business.not_found`) and the client-web page `/p/<slug>` in `src/features/business`; console editing of the page, the SEO worker (M-4) and contact (`/p/<slug>/contact`) are still open.

## Next

Studio removal SR-1 to SR-7, then brand (C-3), then phase 1 tasks once the environment exists.
