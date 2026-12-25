// A small in-memory business behind the API stub: its record and the member's inbox. Times are fixed around `testNow`.
import type { Schemas } from "@promarket/api-client";
import { json, sampleMe, signedInRoutes } from "./api";

type InboxItem = Schemas["InboxItem"];

/** Tuesday 13 October 2026, 12:00 in Tel Aviv (UTC+3 until the last Sunday of October). */
export const testNow = new Date("2026-10-13T09:00:00Z");
export const testToday = "2026-10-13";

export const organizationId = sampleMe.memberships[0]!.organization.id;
const base = `/api/v1/organizations/${organizationId}`;

export interface StudioOptions {
  inbox?: InboxItem[];
}

/** The business's state and the stub routes that read and change it. */
export function createStudio(options: StudioOptions = {}) {
  const inbox = options.inbox ?? [];

  const routes: Record<string, unknown> = {
    ...signedInRoutes,
    [`GET ${base}`]: {
      id: organizationId,
      slug: "neshima",
      displayName: "נשימה מיזוג אוויר",
      status: "active",
      countryCode: "IL",
      defaultLocale: "he-IL",
      timeZone: "Asia/Jerusalem",
      currencyCode: "ILS",
      joinLinkEnabled: true,
      createdAt: "2026-10-01T08:00:00Z",
      version: "1",
    },
    [`GET ${base}/me/notifications`]: () =>
      json({ items: inbox, unreadCount: inbox.filter((item) => !item.readAt).length, nextBefore: null }),
  };
  for (const item of inbox) {
    routes[`POST ${base}/me/notifications/${item.id}/read`] = () => {
      item.readAt = testNow.toISOString();
      return new Response(null, { status: 204 });
    };
  }

  return { routes, inbox };
}
