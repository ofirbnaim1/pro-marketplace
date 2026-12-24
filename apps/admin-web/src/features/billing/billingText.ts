import type { Schemas } from "@promarket/api-client";
import type { ChipTone } from "../../shared/design-system";
import { formatDate, toIsoDate } from "../../shared/utilities/dates";

export type SubscriptionState = Schemas["SubscriptionState"];

/** The subscription states (docs/28 section 4, docs/53 section 3) as the business reads them. */
export const subscriptionStates: Record<SubscriptionState, { label: string; tone: ChipTone }> = {
  trialing: { label: "חודש ניסיון", tone: "info" },
  active: { label: "פעיל", tone: "success" },
  past_due: { label: "ממתין לתשלום", tone: "warning" },
  grace: { label: "בתקופת חסד", tone: "warning" },
  restricted: { label: "מושהה", tone: "danger" },
  canceled: { label: "הסתיים", tone: "neutral" },
};

/** "‏69 ₪" from agorot, VAT included (R-8). */
export function money(minor: number, currency = "ILS"): string {
  return new Intl.NumberFormat("he-IL", {
    style: "currency",
    currency,
    maximumFractionDigits: minor % 100 === 0 ? 0 : 2,
  }).format(minor / 100);
}

/** "69 ₪ לחודש", or "ללא תשלום" for the trial. */
export function priceText(plan: Schemas["PlanVersion"]): string {
  if (plan.priceMinor === 0) return "ללא תשלום";
  return `${money(plan.priceMinor, plan.currency)} ${plan.interval === "year" ? "לשנה" : "לחודש"}`;
}

export function day(iso: string | null | undefined): string {
  return iso ? formatDate(toIsoDate(new Date(iso))) : "";
}

/** What each sold plan gives (docs/51 section 5), in the owner's words. */
export const planFeatures: Record<string, string[]> = {
  founders: ["כל מה שבמסלול המקצועי", "המחיר נעול לתמיד", "ל־50 העסקים הראשונים בכל אזור"],
  pro: ["דף עסק ומקום בחיפוש", "פניות מלקוחות וצ׳אט", "ביקורות ובקשות ביקורת (100 בחודש)", "דוח חודשי"],
  team: ["כל מה שבמסלול המקצועי", "עד 5 אנשי צוות", "עד 3 אזורי שירות"],
};

export const invoiceKinds: Record<Schemas["Invoice"]["kind"], string> = {
  subscription: "חיוב חודשי",
  proration: "הפרש שדרוג",
  credit: "חודש חינם",
  manual: "תשלום ידני",
};

export const invoiceStatuses: Record<Schemas["Invoice"]["status"], { label: string; tone: ChipTone }> = {
  paid: { label: "שולם", tone: "success" },
  failed: { label: "נכשל", tone: "danger" },
  credited: { label: "זיכוי", tone: "info" },
};

/** Why a plan cannot be chosen now (`PlanChoice.unavailableReason`). */
export const unavailableReasons: Record<string, string> = {
  "billing.founders_full": "מחיר המייסדים כבר תפוס באזור שלך.",
  "billing.founders_needs_area": "כדי לקבל מחיר מייסדים, בחרו קודם ערי שירות בדף העסק.",
  "billing.provider_unavailable": "התשלום המקוון עוד לא פעיל. צוות ProMarket ישלח לך קישור לתשלום.",
};
