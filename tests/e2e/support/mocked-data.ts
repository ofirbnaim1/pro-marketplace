import { mockedSlug } from "./mocked-console";

/**
 * Made-up answers for the screens that #684 measures (W-1): enough of each list that the screen lays out as a used
 * studio's does. Every name is made up and every address is on example.com.
 */
const minute = 60_000;
const day = 24 * 60 * minute;
const zone = "Asia/Jerusalem";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const dateIn = (at: number) => new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(at);

const names = ["נועה לוי", "מאיה כהן", "יעל מזרחי", "תמר פרץ", "שירה ביטון", "רוני אברהם", "ליה דהן", "עדי אוחיון"];

export function mockedData(now: number) {
  const today = dateIn(now);
  const person = (n: number) => ({
    id: id(700 + n),
    displayName: names[n % names.length]!,
    givenName: names[n % names.length]!.split(" ")[0],
    familyName: names[n % names.length]!.split(" ")[1],
    status: "active",
    source: "join_link",
    hasLogin: true,
    membershipId: id(800 + n),
    primaryEmail: `member${n}@example.com`,
    primaryPhone: null,
    tags: n % 3 === 0 ? [{ id: id(900), name: "חדשות", color: 2 }] : [],
    createdAt: new Date(now - (30 + n) * day).toISOString(),
    version: "1",
  });
  const me = { ...person(0), displayName: "Noa Member", primaryEmail: "member@example.com" };
  const profile = { ...me, contactPoints: [], consents: [], relationships: [] };
  const inbox = {
    items: [0, 1, 2].map((n) => ({
      id: id(1000 + n),
      kind: "studio.announcement",
      data: {},
      createdAt: new Date(now - (n + 1) * 60 * minute).toISOString(),
      readAt: n === 0 ? null : new Date(now - n * 30 * minute).toISOString(),
      title: "שעות הפתיחה בחג",
      text: "סגור בשישי, פתוח כרגיל בשבוע הבא",
    })),
    unreadCount: 1,
  };
  const trades = [
    { id: id(1200), slug: "mizug-avir", name: "מיזוג אוויר", licensed: false },
    { id: id(1201), slug: "hashmal", name: "חשמלאי", licensed: true },
    { id: id(1202), slug: "instalatsia", name: "אינסטלטור", licensed: false },
  ];
  const cities = [
    { id: id(1300), slug: "raanana", name: "רעננה", area: "sharon" },
    { id: id(1301), slug: "kfar-saba", name: "כפר סבא", area: "sharon" },
  ];
  /** Each answer by the last part of its path; `undefined` for a path no screen here needs. */
  return {
    [`/public/studios/${mockedSlug}/brand`]: () => ({
      slug: mockedSlug,
      appName: "Mock Studio",
      accentId: "sage",
      logoUrl: null,
      instagramHandle: null,
    }),
    "/me/notifications": () => inbox,
    // A member who has not sent an inquiry yet (the home screen's "my inquiries" card).
    "/me/inquiries": () => ({ items: [], unreadConversations: 0, newCount: 0 }),
    "/public/trades": () => ({ items: trades }),
    "/public/cities": () => ({ items: cities }),
    "/public/directory/counts": () => ({
      items: trades.flatMap((trade, t) =>
        cities.map((city, c) => ({ trade: trade.slug, city: city.slug, businesses: 1 + t + c })),
      ),
    }),
    "/me/share-link": () => ({
      link: {
        id: id(1100),
        code: "noa1",
        channel: "referral",
        template: null,
        sessionId: null,
        url: "https://members.promarket.test/j/noa1",
        createdAt: new Date(now - 10 * day).toISOString(),
      },
      reward: null,
    }),
    "/me/profile": () => profile,
    "/tags": () => ({
      items: [{ id: id(900), name: "חדשות", color: 2, peopleCount: 3, createdAt: today, version: "1" }],
    }),
    "/people": () => ({ items: names.map((_, n) => person(n)) }),
  } satisfies Record<string, () => unknown>;
}

export type MockedPath = keyof ReturnType<typeof mockedData>;
