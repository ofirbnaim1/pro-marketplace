// Reviews (docs/55, task M-8): the published reviews of a business for anyone, and the review link a customer
// writes from. The writer is shown as a first name and an initial only; the API never sends more.
import { useInfiniteQuery } from "@tanstack/react-query";
import { ProMarketApiError, unwrap, type Schemas } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";

export type Rating = Schemas["Rating"];
export type PublicReview = Schemas["PublicReview"];
export type ReviewScores = Schemas["ReviewScores"];

export const scoreParameters = [
  { key: "quality", field: "scoreQuality", label: "איכות העבודה" },
  { key: "price", field: "scorePrice", label: "מחיר" },
  { key: "time", field: "scoreTime", label: "עמידה בזמנים" },
  { key: "attitude", field: "scoreAttitude", label: "יחס ושירות" },
] as const;

export const reportReasons = [
  { value: "abuse", label: "תוכן פוגעני" },
  { value: "not_a_customer", label: "הכותב לא היה לקוח" },
  { value: "personal_data", label: "יש בה פרטים אישיים" },
  { value: "other", label: "סיבה אחרת" },
] as const;

export type ReportReason = (typeof reportReasons)[number]["value"];

/** Review link tokens are base64url, 43 characters for 32 bytes; the API takes 20 to 100. */
export const looksLikeReviewToken = (token: string) => /^[\w-]{20,100}$/.test(token);

const retryOnce = (failures: number, error: unknown) =>
  failures < 1 && !(error instanceof ProMarketApiError && error.status < 500);

export function usePublicReviews(slug: string) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: ["public-reviews", slug] as const,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET("/api/v1/public/businesses/{slug}/reviews", {
          params: { path: { slug }, query: { limit: 10, ...(pageParam ? { before: pageParam } : {}) } },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextBefore ?? undefined,
    staleTime: 60_000,
    retry: retryOnce,
  });
}

const one = new Intl.NumberFormat("he-IL", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** "4.5" for a score; "—" while there is none. */
export const scoreText = (score: number | null | undefined) =>
  score === null || score === undefined ? "—" : one.format(score);

/** "ביקורת אחת", "12 ביקורות". */
export const reviewCountText = (count: number) => (count === 1 ? "ביקורת אחת" : `${count} ביקורות`);

const dateFormat = new Intl.DateTimeFormat("he-IL", { day: "numeric", month: "long", year: "numeric" });

export const reviewDate = (iso: string) => dateFormat.format(new Date(iso));
