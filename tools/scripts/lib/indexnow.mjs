// IndexNow (MKT-1, docs/61 section 2): tells the search engines that take IndexNow (Bing, Yandex, Seznam, Naver; not
// Google, which reads the sitemap) which public pages exist, so new and changed pages are crawled within hours. The
// site's sitemap is the list; the key file the Pages worker serves at /<key>.txt proves the submission is ours.

/** The IndexNow endpoint; it forwards a submission to every participating engine. */
export const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";
/** The protocol's limit of URLs in one submission. */
export const INDEXNOW_BATCH = 10_000;

/** True for a usable key: 8 to 128 letters, digits and hyphens (the protocol's rule; the worker checks the same). */
export const isIndexNowKey = (key) => typeof key === "string" && /^[A-Za-z0-9-]{8,128}$/.test(key);

/** Every `<loc>` of a sitemap or sitemap index, XML entities decoded. */
export function sitemapLocs(xml) {
  const decode = (s) =>
    s
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, "&");
  return [...String(xml).matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map((m) => decode(m[1]));
}

/**
 * Reads the sitemap index at `${origin}/sitemap.xml` and every sitemap it names, and answers the page URLs on the
 * site's own host, without duplicates. A sitemap that fails to load throws, so a half list is never submitted.
 */
export async function collectUrls(origin, fetchFn = fetch) {
  const host = new URL(origin).host;
  const read = async (url) => {
    const res = await fetchFn(url, { headers: { accept: "application/xml" } });
    if (!res.ok) throw new Error(`${url} answered ${res.status}`);
    return res.text();
  };
  const index = await read(`${origin}/sitemap.xml`);
  const maps = /<sitemapindex/.test(index) ? sitemapLocs(index) : null;
  const pages = maps ? (await Promise.all(maps.map(read))).flatMap(sitemapLocs) : sitemapLocs(index);
  return [...new Set(pages)].filter((u) => {
    try {
      return new URL(u).host === host;
    } catch {
      return false;
    }
  });
}

/** The submission bodies, at most INDEXNOW_BATCH URLs each. */
export function submissions(origin, key, urls) {
  const host = new URL(origin).host;
  const bodies = [];
  for (let i = 0; i < urls.length; i += INDEXNOW_BATCH) {
    bodies.push({ host, key, keyLocation: `${origin}/${key}.txt`, urlList: urls.slice(i, i + INDEXNOW_BATCH) });
  }
  return bodies;
}

/**
 * Checks that the site serves the key, then submits every sitemap URL. Answers { submitted } or throws with the reason.
 * IndexNow answers 200 or 202 on success; 403 means the key file does not match, 422 a URL outside the host.
 */
export async function submitSite(origin, key, fetchFn = fetch) {
  if (!isIndexNowKey(key)) throw new Error("INDEXNOW_KEY must be 8 to 128 letters, digits and hyphens");
  const clean = origin.replace(/\/+$/, "");
  const keyFile = await fetchFn(`${clean}/${key}.txt`);
  if (!keyFile.ok || (await keyFile.text()).trim() !== key) {
    throw new Error(`${clean}/${key}.txt does not serve the key: build client-web with VITE_INDEXNOW_KEY set`);
  }
  const urls = await collectUrls(clean, fetchFn);
  let submitted = 0;
  for (const body of submissions(clean, key, urls)) {
    const res = await fetchFn(INDEXNOW_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify(body),
    });
    if (res.status !== 200 && res.status !== 202) throw new Error(`IndexNow answered ${res.status}`);
    submitted += body.urlList.length;
  }
  return { submitted };
}
