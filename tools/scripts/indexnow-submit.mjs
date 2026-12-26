#!/usr/bin/env node
// Submits every page in the site's sitemap to IndexNow (MKT-1, docs/61 section 2).
//
//   SITE_ORIGIN=https://example.co.il INDEXNOW_KEY=<key> node tools/scripts/indexnow-submit.mjs
//
// The client app must be built with the same key in VITE_INDEXNOW_KEY, so the site serves /<key>.txt. The weekly
// workflow .github/workflows/indexnow.yml runs this with the repository variables SITE_ORIGIN and INDEXNOW_KEY.
import { submitSite } from "./lib/indexnow.mjs";

const origin = process.env.SITE_ORIGIN ?? "";
const key = process.env.INDEXNOW_KEY ?? "";
if (!/^https:\/\/[^\s/]+$/.test(origin.replace(/\/+$/, ""))) {
  console.error("SITE_ORIGIN must be the site's https origin, for example https://example.co.il");
  process.exit(2);
}
try {
  const { submitted } = await submitSite(origin, key);
  console.log(`IndexNow: submitted ${submitted} URLs from ${origin}/sitemap.xml`);
} catch (error) {
  console.error(`IndexNow: ${error.message}`);
  process.exit(1);
}
