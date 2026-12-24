// The directory (docs/54, task M-3): trades, cities, the ranked search and the counts per trade and city. Every read
// is public and carries public fields only.
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ProMarketApiError, unwrap, type Schemas } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";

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
}

/** A 4xx will not change on a retry; a network error or a 5xx might. */
const retryOnce = (failures: number, error: unknown) =>
  failures < 1 && !(error instanceof ProMarketApiError && error.status < 500);

/** An unknown trade or city slug is 404 `trade.not_found` or `city.not_found`. */
export const isUnknownPlace = (error: unknown) => error instanceof ProMarketApiError && error.status === 404;

/** The app's own first path segments: never a trade, so never sent to the API (a link's token stays in the app). */
const reservedSegments = new Set([
  "auth",
  "inbox",
  "invite",
  "join",
  "login",
  "me",
  "p",
  "profile",
  "r",
  "s",
  "search",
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
    queryKey: ["directory", search.trade, search.city, search.q, search.minRating] as const,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET("/api/v1/public/directory", {
          params: {
            query: {
              trade: search.trade || undefined,
              city: search.city || undefined,
              q: search.q.trim() || undefined,
              minRating: search.minRating ?? undefined,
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
export function searchPath({ trade, city, q, minRating }: DirectorySearch): string {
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
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

/** "מיזוג אוויר ברעננה", "חשמלאים בכל השרון", "כל בעלי המקצוע בהרצליה". */
export function resultsTitle(trade: Trade | null | undefined, city: City | null | undefined): string {
  const what = trade ? trade.name : "בעלי מקצוע";
  return city ? `${what} ב${city.name}` : `${what} באזור השרון`;
}

const ils = new Intl.NumberFormat("he-IL", { style: "currency", currency: "ILS", maximumFractionDigits: 0 });

/** The lowest price on the list, including VAT (R-8); null when the business gave none. */
export function priceFromText(priceFromIls: number | null): string | null {
  return priceFromIls === null ? null : `החל מ־${ils.format(priceFromIls)}`;
}

/** "4.8 (23 ביקורות)", "5.0 (ביקורת אחת)"; null until the business has reviews (M-8). */
/** The median time to the first answer (docs/54 section 4), rounded for reading; null without data. */
export function responseText(minutes: number | null): string | null {
  if (minutes === null) return null;
  if (minutes < 60) return `עונה בדרך כלל תוך ${Math.max(5, Math.ceil(minutes / 5) * 5)} דקות`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours === 1 ? "עונה בדרך כלל תוך שעה" : `עונה בדרך כלל תוך ${hours} שעות`;
  return "עונה בדרך כלל תוך יום או יותר";
}

export function ratingText(entry: Pick<DirectoryEntry, "ratingAverage" | "ratingCount">): string | null {
  if (entry.ratingAverage === null || entry.ratingCount < 1) return null;
  const count = entry.ratingCount === 1 ? "ביקורת אחת" : `${entry.ratingCount} ביקורות`;
  return `${entry.ratingAverage.toFixed(1)} (${count})`;
}
