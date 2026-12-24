// ProMarket's service worker: web push only (docs/30 section 4.3). No caching, no fetch handler.
//
// The push payload carries ids and, since docs/30 step 7, the title and plain body rendered from the business's
// template. Without those (older payloads, and announcements, whose text stays in the inbox) the text is written here
// per kind. Every notice opens the inbox. Keep the kinds in step with InboxScreen.tsx.

/* global self */

const titles = {
  "studio.announcement": "הודעה חדשה",
};

const bodies = {
  "studio.announcement": "הפרטים בתיבת ההודעות באפליקציה.",
};

const text = (value) => (typeof value === "string" && value.trim() ? value.trim() : null);

/** What a push shows, or null for a kind this version does not know (it stays in the inbox). */
function notice(payload) {
  if (!payload || typeof payload !== "object" || !(payload.kind in titles)) return null;
  const params = new URLSearchParams();
  if (payload.organizationId) params.set("studio", payload.organizationId);
  if (payload.inboxItemId) params.set("notification", payload.inboxItemId);
  return {
    title: text(payload.title) || titles[payload.kind],
    options: {
      body: text(payload.body) || bodies[payload.kind],
      dir: "rtl",
      lang: "he",
      tag: payload.inboxItemId || undefined,
      data: { url: `/inbox?${params}` },
    },
  };
}

self.promarketNotice = notice;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let payload = null;
  try {
    payload = event.data ? event.data.json() : null;
  } catch {
    payload = null;
  }
  const shown = notice(payload);
  if (shown) event.waitUntil(self.registration.showNotification(shown.title, shown.options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/inbox", self.location.origin);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => new URL(client.url).origin === url.origin);
      if (open) return open.navigate(url.href).then((client) => (client || open).focus());
      return self.clients.openWindow(url.href);
    }),
  );
});
