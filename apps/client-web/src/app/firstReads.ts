import type { QueryClient } from "@tanstack/react-query";
import type { ProMarketClient } from "@promarket/api-client";
import { activeMemberships, meQuery, type Me } from "../account/account";
import { myProfileQuery } from "../features/member/myProfile";
import { inboxQuery, pickStudio } from "../features/member/studio";
import { readChosenStudio } from "../features/member/studioChoice";

export interface FirstReads {
  queryClient: QueryClient;
  api: ProMarketClient;
  /** The page's path inside the app, without a studio's own basename. */
  pathname: string;
  search: string;
  /** The studio of a studio's own app (`/s/<slug>/`); null for the generic app. */
  studioSlug: string | null;
  now?: Date;
}

/**
 * Starts `POST /session` before the first render, and the first screen's reads as soon as it answers, into the same
 * cache entries the screen then reads (board #537, O1). Without this, the session waits for React's first render and
 * the screen's reads for the account, the layout and the screen to render. A screen this doesn't know, or a member
 * with no business, reads nothing ahead; the screen reads as usual.
 */
export function startFirstReads({ queryClient, api, pathname, search, studioSlug, now }: FirstReads): void {
  queryClient
    .fetchQuery(meQuery(api))
    .then((me) => readScreen({ queryClient, api, pathname, search, studioSlug, now }, me))
    // A failed session is the account's to show when it renders; nothing reads ahead.
    .catch(() => undefined);
}

function readScreen({ queryClient, api, pathname, studioSlug }: FirstReads, me: Me): void {
  const studio = pickStudio(activeMemberships(me), studioSlug, studioSlug ? null : readChosenStudio());
  if (!studio) return;
  const id = studio.id;

  switch (pathname.replace(/\/+$/, "") || "/") {
    case "/":
      // The avatar in the header and the bell's count.
      void queryClient.prefetchQuery(myProfileQuery(api, id));
      void queryClient.prefetchQuery(inboxQuery(api, id));
      break;
    case "/inbox":
      void queryClient.prefetchQuery(inboxQuery(api, id));
      break;
    case "/profile":
      void queryClient.prefetchQuery(myProfileQuery(api, id));
      break;
  }
}
