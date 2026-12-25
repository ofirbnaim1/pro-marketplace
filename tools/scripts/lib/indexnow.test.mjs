// IndexNow submission (MKT-1): sitemap reading, batching and the key check. node:test only.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { collectUrls, INDEXNOW_BATCH, isIndexNowKey, sitemapLocs, submissions, submitSite } from "./indexnow.mjs";

const ORIGIN = "https://site.example";
const KEY = "indexnow-test-key";

const xml = (body) => ({ ok: true, status: 200, text: async () => body });
const INDEX = `<?xml version="1.0"?><sitemapindex><sitemap><loc>${ORIGIN}/sitemaps/places.xml</loc></sitemap><sitemap><loc>${ORIGIN}/sitemaps/businesses.xml</loc></sitemap></sitemapindex>`;
const PLACES = `<urlset><url><loc>${ORIGIN}/</loc></url><url><loc>${ORIGIN}/chashmal/raanana</loc></url></urlset>`;
const BUSINESSES = `<urlset><url><loc>${ORIGIN}/p/a-b</loc></url><url><loc>${ORIGIN}/</loc></url><url><loc>https://elsewhere.example/x</loc></url></urlset>`;

function fakeSite({ keyBody = KEY, indexNowStatus = 202 } = {}) {
  const posts = [];
  const fetchFn = async (url, init) => {
    if (url === "https://api.indexnow.org/indexnow") {
      posts.push(JSON.parse(init.body));
      return { ok: true, status: indexNowStatus, text: async () => "" };
    }
    if (url === `${ORIGIN}/${KEY}.txt`) return xml(keyBody);
    if (url === `${ORIGIN}/sitemap.xml`) return xml(INDEX);
    if (url === `${ORIGIN}/sitemaps/places.xml`) return xml(PLACES);
    if (url === `${ORIGIN}/sitemaps/businesses.xml`) return xml(BUSINESSES);
    return { ok: false, status: 404, text: async () => "" };
  };
  return { fetchFn, posts };
}

describe("indexnow", () => {
  it("accepts the protocol's keys only", () => {
    assert.equal(isIndexNowKey(KEY), true);
    assert.equal(isIndexNowKey("short"), false);
    assert.equal(isIndexNowKey("has space 12345"), false);
    assert.equal(isIndexNowKey("__PROMARKET_INDEXNOW_KEY__"), false);
  });

  it("reads <loc> values and decodes entities", () => {
    assert.deepEqual(sitemapLocs("<loc>https://a/?x=1&amp;y=2</loc><loc> https://a/b </loc>"), [
      "https://a/?x=1&y=2",
      "https://a/b",
    ]);
  });

  it("collects every page of every sitemap once, on the site's own host only", async () => {
    const { fetchFn } = fakeSite();
    assert.deepEqual(await collectUrls(ORIGIN, fetchFn), [
      `${ORIGIN}/`,
      `${ORIGIN}/chashmal/raanana`,
      `${ORIGIN}/p/a-b`,
    ]);
  });

  it("splits a long list into batches the protocol allows", () => {
    const urls = Array.from({ length: INDEXNOW_BATCH + 1 }, (_, i) => `${ORIGIN}/p/b${i}`);
    const bodies = submissions(ORIGIN, KEY, urls);
    assert.equal(bodies.length, 2);
    assert.equal(bodies[0].urlList.length, INDEXNOW_BATCH);
    assert.deepEqual(
      { host: bodies[1].host, key: bodies[1].key, keyLocation: bodies[1].keyLocation },
      { host: "site.example", key: KEY, keyLocation: `${ORIGIN}/${KEY}.txt` },
    );
  });

  it("submits after the key file checks out", async () => {
    const { fetchFn, posts } = fakeSite();
    assert.deepEqual(await submitSite(`${ORIGIN}/`, KEY, fetchFn), { submitted: 3 });
    assert.equal(posts.length, 1);
  });

  it("refuses to submit when the site does not serve the key, or IndexNow refuses", async () => {
    await assert.rejects(submitSite(ORIGIN, KEY, fakeSite({ keyBody: "other" }).fetchFn), /does not serve the key/);
    await assert.rejects(submitSite(ORIGIN, KEY, fakeSite({ indexNowStatus: 403 }).fetchFn), /answered 403/);
    await assert.rejects(submitSite(ORIGIN, "bad", fakeSite().fetchFn), /8 to 128/);
  });
});
