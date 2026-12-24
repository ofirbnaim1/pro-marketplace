// A business's public page, `/p/<slug>` (docs/51 section 3, docs/52 section 5, task M-2). The read is public and
// carries the business's own public fields only; no person's data.
import { useQuery } from "@tanstack/react-query";
import { ProMarketApiError, unwrap, type Schemas } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";

export type PublicBusiness = Schemas["PublicBusiness"];
export type PublicPriceLine = Schemas["PriceLine"];

/** A 4xx will not change on a retry; a network error or a 5xx might. */
const retryOnce = (failures: number, error: unknown) =>
  failures < 1 && !(error instanceof ProMarketApiError && error.status < 500);

/** An unknown slug and a page that is not published both answer 404 `business.not_found`. */
export const isBusinessNotFound = (error: unknown) => error instanceof ProMarketApiError && error.status === 404;

/** A slug as the API writes it (organizations.slug): lowercase Latin letters, digits and hyphens, 3 to 40 characters. */
export const isBusinessSlug = (slug: string) => /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(slug);

export function usePublicBusiness(slug: string) {
  const api = useApi();
  return useQuery({
    queryKey: ["public-business", slug] as const,
    queryFn: () => unwrap(api.GET("/api/v1/public/businesses/{slug}", { params: { path: { slug } } })),
    // The API caches the page for five minutes; so does the app.
    staleTime: 5 * 60_000,
    retry: retryOnce,
  });
}

const ils = new Intl.NumberFormat("he-IL", { style: "currency", currency: "ILS", maximumFractionDigits: 0 });

/** A price line's price in whole ILS including VAT (R-8); no price at all means "ask for a quote". */
export function priceLineText({ priceFromIls: from, priceToIls: to }: PublicPriceLine): string {
  if (from !== null && to !== null) return from === to ? ils.format(from) : `${ils.format(from)}–${ils.format(to)}`;
  if (from !== null) return `החל מ־${ils.format(from)}`;
  if (to !== null) return `עד ${ils.format(to)}`;
  return "לפי הצעת מחיר";
}

/** "שנה אחת בתחום", "12 שנים בתחום"; null for a business that did not say, or one in its first year. */
export function yearsText(years: number | null): string | null {
  if (years === null || years < 1) return null;
  return years === 1 ? "שנה אחת בתחום" : `${years} שנים בתחום`;
}
