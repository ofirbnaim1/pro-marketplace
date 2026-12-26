import { isIos } from "../../app/install";

/**
 * The device the download page explains first (docs/61 section 2). The person can switch to another one, e.g. to help
 * someone else; this is only the default. Told by the user agent: an iPad that says it is a Mac counts as an iPhone.
 */
export type Device = "android" | "ios" | "desktop";

export function currentDevice(agent: string = navigator.userAgent): Device {
  if (isIos()) return "ios";
  if (/\bAndroid\b/i.test(agent)) return "android";
  return "desktop";
}

/**
 * The browser on an iPhone: Safari keeps the share button at the bottom, Chrome beside the address bar. Since iOS 16.4
 * both add a web app to the Home Screen, so both get the steps; only the first step's words differ.
 */
export type IosBrowser = "safari" | "chrome" | "other";

export function iosBrowser(agent: string = navigator.userAgent): IosBrowser {
  if (/\bCriOS\//.test(agent)) return "chrome";
  if (/\b(FxiOS|EdgiOS|OPiOS|YaBrowser|DuckDuckGo)\b/.test(agent)) return "other";
  return "safari";
}

/** The Google Play listing, once it exists (docs/61 section 4); until then Android installs from the browser. */
export function playStoreUrl(): string | null {
  const url = import.meta.env.VITE_PLAY_STORE_URL?.trim();
  return url && /^https:\/\/play\.google\.com\//.test(url) ? url : null;
}
