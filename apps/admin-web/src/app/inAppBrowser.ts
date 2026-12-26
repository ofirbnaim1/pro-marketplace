/**
 * The browsers inside Instagram, Facebook and TikTok (board #404, SL-7). A link opened there would install the social
 * app's view, not ProMarket, so the download page (docs/61) first sends the person to the real browser. Told by the
 * user agent only: these browsers have no other sign. A copy of apps/client-web's `app/inAppBrowser.ts`.
 */

/** The app whose browser this is; `webview` is any other Android app showing the page in its own view. */
export type InAppBrowser = "instagram" | "facebook" | "tiktok" | "line" | "webview";

const kinds: [InAppBrowser, RegExp][] = [
  ["instagram", /\bInstagram\b/i],
  ["facebook", /\bFB(AN|AV|IOS|_IAB|DV|SV)\b|\bFBAN\/|\bFBAV\/|\bMessenger(ForiOS|LiteForiOS)?\b/i],
  ["tiktok", /\bTikTok\b|\bmusical_ly\b|\bBytedanceWebview\b|\btrill_/i],
  ["line", /\bLine\/\d/],
  // Android's own WebView says `; wv)` (developer.chrome.com, "User-Agent strings"); Chrome itself never does.
  ["webview", /\bAndroid\b.*;\s?wv\)/],
];

/** Which in-app browser `agent` is, or null for a real browser (Chrome, Safari, Samsung Internet, Firefox). */
export function inAppBrowser(agent: string = currentAgent()): InAppBrowser | null {
  for (const [kind, pattern] of kinds) if (pattern.test(agent)) return kind;
  return null;
}

export function isInAppBrowser(agent?: string): boolean {
  return inAppBrowser(agent) !== null;
}

/** Where the "פתיחה בדפדפן" card sends the person: Chrome by an intent link on Android, words on an iPhone. */
export type OpenInBrowserWay = { kind: "android"; href: string } | { kind: "ios" };

/** Android opens `url` in Chrome through an `intent://` link; an iPhone has no such link, so it gets the steps. */
export function openInBrowserWay(url: string, agent: string = currentAgent()): OpenInBrowserWay {
  if (/\bAndroid\b/i.test(agent)) {
    const target = new URL(url);
    const href = `intent://${target.host}${target.pathname}${target.search}#Intent;scheme=${target.protocol.replace(":", "")};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(url)};end`;
    return { kind: "android", href };
  }
  return { kind: "ios" };
}

function currentAgent(): string {
  return typeof navigator === "undefined" ? "" : navigator.userAgent;
}
