// The member's business on the real API: which one the app shows, its clock and the inbox (docs/30). Every key starts
// with the organization's id, so two businesses never share a cache entry.
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ProMarketApiError, unwrap, type Schemas, type ProMarketClient } from "@promarket/api-client";
import { activeMemberships, useAccount, type MyMembership } from "../../account/account";
import { useApi } from "../../api/ApiProvider";
import { useStudioPath } from "../../app/studioPath";
import type { IsoDate } from "../../shared/utilities/dates";
import { useNow } from "./clock";
import { useChosenStudio } from "./studioChoice";
import { defaultTimeZone, studioToday } from "./studioTime";

export type InboxItem = Schemas["InboxItem"];

/** The studio the member app shows. */
export interface Studio {
  id: string;
  slug: string;
  name: string;
}

/**
 * A studio's own app (`/s/<slug>/`) shows that studio, and nothing when the member has no active membership there.
 * The generic app shows the studio this device chose in the switcher, else the first active membership (docs/35 W-5).
 */
export function useStudio(): Studio | null {
  return pickStudio(activeMemberships(useAccount()), useStudioPath(), useChosenStudio());
}

/** `useStudio` outside React: the studio of a studio's own app (`path`), else the chosen one, else the first. */
export function pickStudio(memberships: MyMembership[], path: string | null, chosen: string | null): Studio | null {
  const studio = path
    ? memberships.find((membership) => membership.organization.slug === path)
    : (memberships.find((membership) => membership.organization.id === chosen) ?? memberships[0]);
  return studio ? studioOf(studio) : null;
}

export const studioOf = ({ organization }: MyMembership): Studio => ({
  id: organization.id,
  slug: organization.slug,
  name: organization.displayName,
});

export const studioKeys = {
  organization: (organizationId: string) => ["studio", organizationId, "organization"] as const,
  inbox: (organizationId: string) => ["studio", organizationId, "inbox"] as const,
};

const org = (organizationId: string) => ({ params: { path: { organizationId } } });

/** A 4xx will not change on a retry; a network error or a 5xx might. */
const retryOnce = (failures: number, error: unknown) =>
  failures < 1 && !(error instanceof ProMarketApiError && error.status < 500);

/**
 * The studio's IANA time zone. The session's membership carries it (#524), so a screen doesn't wait a round for the
 * studio record; an older API leaves it out, and then the record is read, with the API's default until it loads or
 * when it cannot be read. A record already in the cache (seeded by `/me/home`) wins.
 */
export function useStudioTimeZone(organizationId: string): string {
  const api = useApi();
  const fromSession =
    useAccount().memberships.find((membership) => membership.organization.id === organizationId)?.organization
      .timeZone ?? null;
  const query = useQuery({
    queryKey: studioKeys.organization(organizationId),
    queryFn: () => unwrap(api.GET("/api/v1/organizations/{organizationId}", org(organizationId))),
    enabled: fromSession === null,
    staleTime: Infinity,
    retry: retryOnce,
  });
  return query.data?.timeZone ?? fromSession ?? defaultTimeZone;
}

/** The studio's time zone, the current moment and today's date in the studio. */
export function useStudioClock(organizationId: string): { timeZone: string; now: Date; today: IsoDate } {
  const timeZone = useStudioTimeZone(organizationId);
  const now = useNow();
  return { timeZone, now, today: studioToday(timeZone, now) };
}

export function useInbox(organizationId: string, enabled = true) {
  return useQuery({ ...inboxQuery(useApi(), organizationId), enabled });
}

export const inboxQuery = (api: ProMarketClient, organizationId: string) =>
  queryOptions({
    queryKey: studioKeys.inbox(organizationId),
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/organizations/{organizationId}/me/notifications", {
          params: { path: { organizationId }, query: { limit: 30 } },
        }),
      ),
    staleTime: 30_000,
    retry: retryOnce,
  });

export function useMarkRead(organizationId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (itemId: string) =>
      unwrap(
        api.POST("/api/v1/organizations/{organizationId}/me/notifications/{itemId}/read", {
          params: { path: { organizationId, itemId } },
        }),
      ),
    // Marking read is idempotent, so a throttled or cold API (503) gets a second try.
    retry: retryOnce,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: studioKeys.inbox(organizationId) }),
  });
}
