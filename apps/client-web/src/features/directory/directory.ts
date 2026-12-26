// The directory (docs/54, task M-3): trades, cities, the ranked search and the counts per trade and city. Every read
// is public and carries public fields only.
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ProMarketApiError, unwrap, type Schemas } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";
import { shekels } from "../../shared/utilities/shekels";

export type Trade = Schemas["Trade"];
export type City = Schemas["City"];
export type DirectoryEntry = Schemas["DirectoryEntry"];
export type DirectoryPage = Schemas["DirectoryPage"];

/** What the results page searches by; empty strings mean "every". */
export interface DirectorySearch {
  trade: string;
  city: string;
  q: string;
  /** Only businesses rated at least this (M-8); null for any. */
  minRating: number | null;
  /** Only businesses open now by their hours (task HOURS-1). */
  openNow?: boolean;
  /** Only businesses with 24/7 emergency service (task HOURS-1). */
  emergency?: boolean;
  /** The order of the list; "recommended" (ranking v1) when absent. */
  sort?: DirectorySort;
}

export type DirectorySort = "recommended" | "rating" | "reviews" | "reply";

/** The sorts, in the order of the menu, with the words the customer sees. */
export const sortOptions: readonly { value: DirectorySort; label: string }[] = [
  { value: "recommended", label: "מומלצים" },
  { value: "rating", label: "דירוג גבוה" },
  { value: "reviews", label: "הכי הרבה ביקורות" },
  { value: "reply", label: "מענה מהיר" },
];

export const isDirectorySort = (value: string | null): value is DirectorySort =>
  sortOptions.some((option) => option.value === value);

/** A 4xx will not change on a retry; a network error or a 5xx might. */
const retryOnce = (failures: number, error: unknown) =>
  failures < 1 && !(error instanceof ProMarketApiError && error.status < 500);

/** An unknown trade or city slug is 404 `trade.not_found` or `city.not_found`. */
export const isUnknownPlace = (error: unknown) => error instanceof ProMarketApiError && error.status === 404;

/** The app's own first path segments: never a trade, so never sent to the API (a link's token stays in the app). */
const reservedSegments = new Set([
  "accessibility",
  "app",
  "auth",
  "how-it-works",
  "inbox",
  "invite",
  "join",
  "login",
  "me",
  "p",
  "privacy",
  "profile",
  "pros",
  "r",
  "s",
  "search",
  "terms",
]);

/** A trade's or a city's slug as the API writes it: lowercase Latin letters, digits and hyphens. */
export const isPlaceSlug = (slug: string) => /^[a-z][a-z0-9-]{0,38}[a-z0-9]$/.test(slug) && !reservedSegments.has(slug);

export function useTrades() {
  const api = useApi();
  return useQuery({
    queryKey: ["public-trades"] as const,
    queryFn: () => unwrap(api.GET("/api/v1/public/trades")),
    // Reference data changes only with a migration; the API caches it an hour.
    staleTime: 60 * 60_000,
    retry: retryOnce,
  });
}

export function useCities() {
  const api = useApi();
  return useQuery({
    queryKey: ["public-cities"] as const,
    queryFn: () => unwrap(api.GET("/api/v1/public/cities")),
    staleTime: 60 * 60_000,
    retry: retryOnce,
  });
}

export function useDirectoryCounts() {
  const api = useApi();
  return useQuery({
    queryKey: ["directory-counts"] as const,
    queryFn: () => unwrap(api.GET("/api/v1/public/directory/counts")),
    staleTime: 60_000,
    retry: retryOnce,
  });
}

export const DIRECTORY_PAGE_SIZE = 20;

export function useDirectory(search: DirectorySearch) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: [
      "directory",
      search.trade,
      search.city,
      search.q,
      search.minRating,
      search.openNow,
      search.emergency,
      search.sort ?? "recommended",
    ] as const,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET("/api/v1/public/directory", {
          params: {
            query: {
              trade: search.trade || undefined,
              city: search.city || undefined,
              q: search.q.trim() || undefined,
              minRating: search.minRating ?? undefined,
              openNow: search.openNow || undefined,
              emergency: search.emergency || undefined,
              sort: search.sort && search.sort !== "recommended" ? search.sort : undefined,
              cursor: pageParam ?? undefined,
              limit: DIRECTORY_PAGE_SIZE,
            },
          },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last: DirectoryPage) => last.nextCursor,
    // The API caches the directory a minute; so does the app.
    staleTime: 60_000,
    retry: retryOnce,
  });
}

/** The results page's address: `/<trade>/<city>`, `/<trade>`, or `/search?city=…` without a trade; `q` in the query. */
export function searchPath({ trade, city, q, minRating, openNow, emergency, sort }: DirectorySearch): string {
  const params = new URLSearchParams();
  let path: string;
  if (trade && city) path = `/${trade}/${city}`;
  else if (trade) path = `/${trade}`;
  else {
    path = "/search";
    if (city) params.set("city", city);
  }
  if (q.trim()) params.set("q", q.trim());
  if (minRating !== null) params.set("minRating", String(minRating));
  if (openNow) params.set("openNow", "1");
  if (emergency) params.set("emergency", "1");
  if (sort && sort !== "recommended") params.set("sort", sort);
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

/** "מיזוג אוויר ברעננה", "חשמלאים בכל השרון", "כל בעלי המקצוע בהרצליה". */
export function resultsTitle(trade: Trade | null | undefined, city: City | null | undefined): string {
  const what = trade ? trade.name : "בעלי מקצוע";
  return city ? `${what} ב${city.name}` : `${what} באזור השרון`;
}

/**
 * "How much does it cost" for a list (MKT-1, docs/61 section 2): the lowest, typical (median) and highest starting
 * price among the businesses shown. Null with fewer than three prices, so one business never stands for a trade. The
 * Pages worker writes the same sentence into the pre-rendered page (`priceSummary` in public/_worker.js).
 */
export function priceSummaryLine(
  trade: Trade | null | undefined,
  city: City | null | undefined,
  items: readonly DirectoryEntry[],
): string | null {
  if (!trade) return null;
  const prices = items
    .map((entry) => entry.priceFromIls)
    .filter((n): n is number => typeof n === "number" && Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
  const low = prices[0];
  const high = prices[prices.length - 1];
  if (prices.length < 3 || low === undefined || high === undefined) return null;
  const mid = Math.floor(prices.length / 2);
  const median = prices.length % 2 ? prices[mid]! : Math.round((prices[mid - 1]! + prices[mid]!) / 2);
  const where = city ? `ב${city.name}` : "באזור השרון";
  return `כמה עולה ${trade.name} ${where}? לפי המחירונים של ${prices.length} בעלי מקצוע כאן, מחיר ההתחלה הוא בין ${shekels(
    low,
  )} ל־${shekels(high)}, ובדרך כלל סביב ${shekels(median)}.`;
}

/** The lowest price on the list, including VAT (R-8); null when the business gave none. */
export function priceFromText(priceFromIls: number | null): string | null {
  return priceFromIls === null ? null : `החל מ־${shekels(priceFromIls)}`;
}

/** The median time to the first answer (docs/54 section 4), rounded for reading; null without data. */
export function responseText(minutes: number | null): string | null {
  if (minutes === null) return null;
  if (minutes < 60) return `משיבים תוך כ־${Math.max(5, Math.ceil(minutes / 5) * 5)} דקות`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours === 1 ? "משיבים תוך כשעה" : `משיבים תוך כ־${hours} שעות`;
  return "משיבים תוך יום או יותר";
}

/** "4.8 (23 ביקורות)", "5.0 (ביקורת אחת)"; null until the business has reviews (M-8). */
export function ratingText(entry: Pick<DirectoryEntry, "ratingAverage" | "ratingCount">): string | null {
  if (entry.ratingAverage === null || entry.ratingCount < 1) return null;
  const count = entry.ratingCount === 1 ? "ביקורת אחת" : `${entry.ratingCount} ביקורות`;
  return `${entry.ratingAverage.toFixed(1)} (${count})`;
}
