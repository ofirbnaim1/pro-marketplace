import { DownloadPage, type DownloadCopy } from "./DownloadPage";

/** The customers' app, when its address is known (VITE_CLIENT_URL). */
function customerDownloadUrl(): string | null {
  const base = (import.meta.env.VITE_CLIENT_URL ?? "").trim().replace(/\/+$/, "");
  return /^https?:\/\//.test(base) ? `${base}/app` : null;
}

const customerUrl = customerDownloadUrl();

const copy: DownloadCopy = {
  appName: "ProMarket ניהול",
  title: "ProMarket לעסקים, באפליקציה",
  lead: "הפניות, הצ׳אט עם הלקוחות והביקורות של העסק, תמיד בכיס.",
  benefits: [
    { icon: "bell", text: "התראה על כל פנייה חדשה, כדי לענות ראשונים" },
    { icon: "star", text: "בקשת ביקורת מלקוח מרוצה בנגיעה אחת" },
    { icon: "home", text: "נפתחת מהמסך הראשי, בטלפון ובמחשב" },
  ],
  homePath: "/",
  other: customerUrl ? { text: "מחפשים בעל מקצוע?", link: "לאפליקציה ללקוחות", href: customerUrl } : null,
};

/** The professionals' download page, `/app` (docs/61 section 2): public, so a link works before signing in. */
export function BusinessDownloadPage() {
  return <DownloadPage copy={copy} />;
}
