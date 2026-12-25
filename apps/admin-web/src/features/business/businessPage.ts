// The professional's business page in the console (docs/51 journey 2.2, docs/52 section 5, task M-2 console half):
// reads and writes of the page, its trades, cities, price lines, pictures of work and publish switch, plus the
// listing rule (R-1) and onboarding steps derived from them. Keys start with ["studio", organizationId] so a picture
// upload (features/console/media.ts) refreshes them too.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { unwrap, type Schemas } from "@promarket/api-client";
import { meKey } from "../../account/account";
import { useApi } from "../../api/ApiProvider";
import { useStudio } from "../console/studio";
import { shekels } from "../../shared/utilities/shekels";

export type BusinessPage = Schemas["BusinessPage"];
export type BusinessPicture = Schemas["BusinessPicture"];
export type ListingGap = BusinessPage["listing"]["missing"][number];
export type PriceLineInput = Schemas["PriceLineInput"];

/** The limits the API checks too (contract `BusinessPage`, `UpdateBusinessPageRequest`). */
export const limits = {
  about: 1500,
  years: 80,
  priceLines: 20,
  label: 80,
  price: 1_000_000,
  trades: 5,
  cities: 20,
  caption: 120,
} as const;

export const pageKey = (organizationId: string) => ["studio", organizationId, "business-page"] as const;
export const picturesKey = (organizationId: string) => ["studio", organizationId, "business-pictures"] as const;
/** The same key the verification screen (M-8) uses, so both read one copy. */
export const verificationKey = (organizationId: string) => ["business-verification", organizationId] as const;
export const organizationKey = (organizationId: string) => ["studio", organizationId, "organization"] as const;

export function useBusinessPage() {
  const api = useApi();
  const { organizationId } = useStudio();
  return useQuery({
    queryKey: pageKey(organizationId),
    queryFn: () =>
      unwrap(api.GET("/api/v1/organizations/{organizationId}/business/page", { params: { path: { organizationId } } })),
  });
}

export function useBusinessPictures() {
  const api = useApi();
  const { organizationId } = useStudio();
  return useQuery({
    queryKey: picturesKey(organizationId),
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/organizations/{organizationId}/business/pictures", { params: { path: { organizationId } } }),
      ),
  });
}

export function useVerification() {
  const api = useApi();
  const { organizationId } = useStudio();
  return useQuery({
    queryKey: verificationKey(organizationId),
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/organizations/{organizationId}/business/verification", {
          params: { path: { organizationId } },
        }),
      ),
  });
}

export function useOrganization() {
  const api = useApi();
  const { organizationId } = useStudio();
  return useQuery({
    queryKey: organizationKey(organizationId),
    queryFn: () => unwrap(api.GET("/api/v1/organizations/{organizationId}", { params: { path: { organizationId } } })),
  });
}

/** The launch trades and cities (reference data, cached an hour by the API). */
export function useReferenceData() {
  const api = useApi();
  const trades = useQuery({
    queryKey: ["marketplace", "trades"],
    queryFn: () => unwrap(api.GET("/api/v1/public/trades")),
    staleTime: 60 * 60 * 1000,
  });
  const cities = useQuery({
    queryKey: ["marketplace", "cities"],
    queryFn: () => unwrap(api.GET("/api/v1/public/cities")),
    staleTime: 60 * 60 * 1000,
  });
  return { trades, cities };
}

/** Every write of the page answers with the page as it is now, rule R-1 included: it replaces the cached copy. */
function usePageWrite<T>(write: (organizationId: string, value: T) => Promise<BusinessPage>) {
  const queryClient = useQueryClient();
  const { organizationId } = useStudio();
  return useMutation({
    mutationFn: (value: T) => write(organizationId, value),
    onSuccess: (page) => queryClient.setQueryData(pageKey(organizationId), page),
  });
}

export function useSavePage() {
  const api = useApi();
  return usePageWrite(
    (organizationId, { version, ...body }: { version: string } & Schemas["UpdateBusinessPageRequest"]) =>
      unwrap(
        api.PUT("/api/v1/organizations/{organizationId}/business/page", {
          params: { path: { organizationId }, header: { "If-Match": version } },
          body,
        }),
      ),
  );
}

export function useSetTrades() {
  const api = useApi();
  return usePageWrite((organizationId, tradeIds: string[]) =>
    unwrap(
      api.PUT("/api/v1/organizations/{organizationId}/business/trades", {
        params: { path: { organizationId } },
        body: { tradeIds },
      }),
    ),
  );
}

export function useSetCities() {
  const api = useApi();
  return usePageWrite((organizationId, cityIds: string[]) =>
    unwrap(
      api.PUT("/api/v1/organizations/{organizationId}/business/cities", {
        params: { path: { organizationId } },
        body: { cityIds },
      }),
    ),
  );
}

/** Rule R-7 (docs/56 section 1.3): back in the directory after a pause for unanswered inquiries. */
export function useResumeListing() {
  const api = useApi();
  return usePageWrite((organizationId, _: void) =>
    unwrap(
      api.POST("/api/v1/organizations/{organizationId}/business/resume", { params: { path: { organizationId } } }),
    ),
  );
}

export function useSetPublished() {
  const api = useApi();
  return usePageWrite((organizationId, published: boolean) =>
    unwrap(
      api.PUT("/api/v1/organizations/{organizationId}/business/publication", {
        params: { path: { organizationId } },
        body: { published },
      }),
    ),
  );
}

/** The business's name is the organization's display name (PATCH /organizations/{id}, If-Match). */
export function useRenameBusiness() {
  const api = useApi();
  const queryClient = useQueryClient();
  const { organizationId } = useStudio();
  return useMutation({
    mutationFn: ({ displayName, version }: { displayName: string; version: string }) =>
      unwrap(
        api.PATCH("/api/v1/organizations/{organizationId}", {
          params: { path: { organizationId }, header: { "If-Match": version } },
          body: { displayName },
        }),
      ),
    onSuccess: async (organization) => {
      queryClient.setQueryData(organizationKey(organizationId), organization);
      // The name shows in the console frame (GET /me) and on the page.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: meKey }),
        queryClient.invalidateQueries({ queryKey: pageKey(organizationId) }),
      ]);
    },
  });
}

export function useArrangePictures() {
  const api = useApi();
  const queryClient = useQueryClient();
  const { organizationId } = useStudio();
  return useMutation({
    mutationFn: (pictures: Schemas["BusinessPictureInput"][]) =>
      unwrap(
        api.PUT("/api/v1/organizations/{organizationId}/business/pictures", {
          params: { path: { organizationId } },
          body: { pictures },
        }),
      ),
    onSuccess: (list) => queryClient.setQueryData(picturesKey(organizationId), list),
  });
}

export function useRemoveBusinessPicture() {
  const api = useApi();
  const queryClient = useQueryClient();
  const { organizationId } = useStudio();
  return useMutation({
    mutationFn: (mediaId: string) =>
      unwrap(
        api.DELETE("/api/v1/organizations/{organizationId}/business/pictures/{mediaId}", {
          params: { path: { organizationId, mediaId } },
        }),
      ),
    // The picture count is part of rule R-1, so the page is read again too.
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: picturesKey(organizationId) }),
        queryClient.invalidateQueries({ queryKey: pageKey(organizationId) }),
      ]),
  });
}

/** Where the customer app is, for "view the public page"; unset in tests and until configured. */
export function publicPageUrl(slug: string): string | null {
  const base = (import.meta.env.VITE_CLIENT_URL ?? "").replace(/\/+$/, "");
  return base ? `${base}/p/${slug}` : null;
}

/** How a price line reads on the public page. */
export function priceText(line: { priceFromIls: number | null; priceToIls: number | null }): string {
  const { priceFromIls: from, priceToIls: to } = line;
  if (from !== null && to !== null) return from === to ? shekels(from) : `${shekels(from)}–${shekels(to)}`;
  if (from !== null) return `החל מ־${shekels(from)}`;
  if (to !== null) return `עד ${shekels(to)}`;
  return "לפי הצעת מחיר";
}

/** Why a business is not in the directory (R-1), as the owner reads it, and where to fix it. */
export interface GapText {
  title: string;
  hint: string;
}

export const gapText: Record<ListingGap, GapText> = {
  verification: {
    title: "העסק עוד לא אומת",
    hint: "שלחו מספר עוסק (ורישיון, לתחום שדורש) וצוות ProMarket יאשר, בדרך כלל תוך יומיים.",
  },
  licence: {
    title: "חסר רישיון מאושר",
    hint: "התחום שלכם דורש רישיון. שלחו את פרטי הרישיון ותאריך התפוגה, וצוות ProMarket יאשר, בדרך כלל תוך יומיים.",
  },
  subscription: {
    title: "אין מנוי פעיל",
    hint: "העמוד מופיע בחיפוש בתקופת הניסיון או עם מנוי פעיל.",
  },
  name: { title: "חסר שם לעסק", hint: "השם מופיע בראש העמוד ובתוצאות החיפוש." },
  trade: { title: "לא נבחר תחום", hint: "בחרו לפחות תחום אחד, למשל מיזוג אוויר." },
  city: { title: "לא נבחרו ערים", hint: "בחרו לפחות עיר אחת שבה אתם עובדים." },
  picture: { title: "אין תמונות עבודה", hint: "העלו לפחות תמונה אחת של עבודה שעשיתם." },
  published: { title: "העמוד מוסתר", hint: "הסתרתם את העמוד. פרסמו אותו כדי שיופיע בחיפוש." },
  paused: {
    title: "העסק הושהה בחיפוש",
    hint: "שלוש פניות אחרונות לא נענו תוך 24 שעות. ענו לפניות שמחכות, או חזרו לחיפוש עכשיו. מעכשיו נספרות רק פניות חדשות.",
  },
};

export type StepKey = "details" | "areas" | "prices" | "pictures" | "verification" | "publish";

export interface OnboardingStep {
  key: StepKey;
  title: string;
  hint: string;
  done: boolean;
  /** Not needed for the listing (R-1): it can wait. */
  optional?: boolean;
  /** Sent and waiting for someone else (the operator's approval). */
  waiting?: boolean;
}

/**
 * The new professional's steps, in the order they are best done (docs/51 journey 2.2): details, trades and cities,
 * prices, pictures, verification, publish. Each is read from the page, its verification and rule R-1.
 */
export function onboardingSteps(
  page: BusinessPage,
  verification: Schemas["BusinessVerification"] | undefined,
): OnboardingStep[] {
  const verified = page.verificationStatus === "approved";
  const sent = verification?.submittedAt != null && page.verificationStatus === "pending";
  return [
    {
      key: "details",
      title: "פרטי העסק",
      hint: "שם, כמה מילים עליכם ושנות ניסיון",
      done: Boolean(page.displayName.trim()) && Boolean(page.about?.trim()),
    },
    {
      key: "areas",
      title: "תחומים וערים",
      hint: "במה אתם עובדים ואיפה",
      done: page.trades.length > 0 && page.cities.length > 0,
    },
    {
      key: "prices",
      title: "מחירון",
      hint: "כמה שורות מחיר, כולל מע״מ",
      done: page.priceLines.length > 0,
      optional: true,
    },
    {
      key: "pictures",
      title: "תמונות עבודה",
      hint: "עד 12 תמונות של עבודות שעשיתם",
      done: page.pictureCount > 0,
    },
    {
      key: "verification",
      title: "אימות העסק",
      hint: sent ? "הפרטים נשלחו וממתינים לאישור" : "מספר עוסק, ורישיון לתחום שדורש",
      done: verified,
      waiting: sent,
    },
    {
      key: "publish",
      title: "פרסום העמוד",
      hint: page.listing.listed ? "העמוד מופיע בחיפוש" : "העמוד עולה לחיפוש כשהכול מוכן",
      done: page.listing.listed,
    },
  ];
}
