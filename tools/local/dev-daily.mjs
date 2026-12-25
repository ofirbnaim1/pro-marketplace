#!/usr/bin/env node
// Runs the Worker's daily jobs against the local stack (docs/local-run/README.md, task INQ-2):
//
//   pnpm dev:daily
//
// The Worker is a Lambda fed by SQS and does not run under `pnpm dev:all`, so its daily message (`retention.daily`:
// retention, privacy retention, the local picture sweep, review requests after inquiries, rule R-7's pause for
// unanswered inquiries, the directory rebuild) and `billing.daily` never ran locally. `pnpm dev:all` starts the API
// with PROMARKET_LOCAL_DAILY_RUN=true, which maps POST /local-dev/daily-run; this script calls it and prints the counts.
// The API refuses that switch anywhere but PROMARKET_ENVIRONMENT=local outside Lambda, and the route answers only
// the loopback address.
//
// Environment (optional): PROMARKET_API_PORT (default 5080), as for dev:all.

const apiUrl = `http://localhost:${Number(process.env.PROMARKET_API_PORT ?? 5080)}`;

let response;
try {
  response = await fetch(`${apiUrl}/local-dev/daily-run`, { method: "POST" });
} catch {
  console.error(`[dev:daily] The API does not answer at ${apiUrl}. Start the stack with \`pnpm dev:all\` first.`);
  process.exit(1);
}

if (response.status === 401 || response.status === 404) {
  console.error(
    "[dev:daily] The API has no local daily run. Start it with `pnpm dev:all` (it sets PROMARKET_LOCAL_DAILY_RUN=true).",
  );
  process.exit(1);
}

if (!response.ok) {
  console.error(`[dev:daily] The daily run failed: HTTP ${response.status}. See the API's log.`);
  process.exit(1);
}

const { retention, billing } = await response.json();
const privacy = retention.privacy ?? {};
console.log("[dev:daily] Daily run done:");
console.log(`  review requests after inquiries: ${retention.reviewRequests ?? "-"}`);
console.log(`  businesses paused for unanswered inquiries (R-7): ${retention.pausedForUnanswered ?? "-"}`);
console.log(`  businesses in the directory: ${retention.listed ?? "-"}`);
console.log(
  `  retention: ${retention.invitations} invitations, ${retention.inboxItems} inbox items, ${retention.deliveries} deliveries deleted`,
);
console.log(
  `  privacy: ${privacy.inquiriesPurged ?? 0} inquiries purged, ${privacy.unsentPhotosReleased ?? 0} unsent photos and ${privacy.mediaReleased ?? 0} pictures released, ${retention.localMediaFiles ?? 0} local files removed`,
);
console.log(
  `  billing: ${billing.renewed} renewed, ${billing.credited} credited, ${billing.failed} failed, ${billing.restricted} restricted, ${billing.canceled} canceled`,
);
