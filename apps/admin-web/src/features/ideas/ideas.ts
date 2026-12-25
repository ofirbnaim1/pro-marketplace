import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ProMarketApiError, unwrap, type Schemas } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";
import { errorMessage } from "../../api/errors";
import type { ChipTone } from "../../shared/design-system";

export type FeatureIdea = Schemas["FeatureIdea"];
export type FeatureIdeaKind = FeatureIdea["kind"];
export type FeatureIdeaStatus = FeatureIdea["status"];

/** The title's limits, as the API checks them after trimming (migration 0160). */
export const TITLE_MIN = 3;
export const TITLE_MAX = 120;
export const DETAILS_MAX = 2000;

export const kindLabels: Record<FeatureIdeaKind, string> = {
  new: "פיצ'ר חדש",
  improvement: "שיפור למשהו קיים",
};

/** The same words and colors in the customer app, the console and the operator's screen. */
export const statusLabels: Record<FeatureIdeaStatus, string> = {
  new: "התקבל",
  reviewing: "בבדיקה",
  planned: "בתכנון",
  done: "יצא לדרך",
  declined: "לא בתוכנית כרגע",
};

export const statusTones: Record<FeatureIdeaStatus, ChipTone> = {
  new: "neutral",
  reviewing: "info",
  planned: "brand",
  done: "success",
  declined: "cat-taupe",
};

const ideasKey = ["my-feature-ideas"] as const;

export function useMyFeatureIdeas() {
  const api = useApi();
  return useQuery({
    queryKey: ideasKey,
    queryFn: () => unwrap(api.GET("/api/v1/me/feature-ideas")),
    staleTime: 30_000,
  });
}

export function useSendFeatureIdea() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { kind: FeatureIdeaKind; title: string; details: string | null }) =>
      unwrap(api.POST("/api/v1/me/feature-ideas", { body: { app: "console", ...body } })),
    onSuccess: (idea) => {
      queryClient.setQueryData(ideasKey, (list: Schemas["FeatureIdeaList"] | undefined) =>
        list ? { items: [idea, ...list.items] } : list,
      );
      void queryClient.invalidateQueries({ queryKey: ideasKey });
    },
  });
}

const ideaMessages: Record<string, string> = {
  "feature_idea.title_length": `כתבו את הרעיון ב־${TITLE_MIN} עד ${TITLE_MAX} תווים.`,
  "feature_idea.details_too_long": `הפרטים ארוכים מדי: עד ${DETAILS_MAX} תווים.`,
};

export function ideaError(error: unknown, fallback: string): string {
  return (error instanceof ProMarketApiError ? ideaMessages[error.code] : undefined) ?? errorMessage(error, fallback);
}

const dateFormat = new Intl.DateTimeFormat("he-IL", { day: "numeric", month: "short", year: "numeric" });

export const ideaDate = (iso: string) => dateFormat.format(new Date(iso));
