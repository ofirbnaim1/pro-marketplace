import { DownloadPage, type DownloadCopy } from "./DownloadPage";

/** The professionals' app, when its address is known (VITE_BUSINESS_URL, the console's origin). */
function businessDownloadUrl(): string | null {
  const base = (import.meta.env.VITE_BUSINESS_URL ?? "").trim().replace(/\/+$/, "");
  return /^https?:\/\//.test(base) ? `${base}/app` : null;
}

const businessUrl = businessDownloadUrl();

const copy: DownloadCopy = {
  appName: "ProMarket",
  title: "ProMarket באפליקציה",
  lead: "בעלי מקצוע עם דירוגים של לקוחות מאומתים, במרחק נגיעה מהמסך הראשי.",
  benefits: [
    { icon: "bell", text: "התראה ברגע שבעל המקצוע עונה לפנייה שלכם" },
    { icon: "home", text: "נפתחת מהמסך הראשי במסך מלא, כמו כל אפליקציה" },
    { icon: "check", text: "חינם, ומתעדכנת לבד בלי לעשות דבר" },
  ],
  homePath: "/",
  other: businessUrl ? { text: "בעלי מקצוע?", link: "לאפליקציה לניהול העסק", href: businessUrl } : null,
};

/** The customers' download page, `/app` (docs/61 section 2). */
export function CustomerDownloadPage() {
  return <DownloadPage copy={copy} />;
}
