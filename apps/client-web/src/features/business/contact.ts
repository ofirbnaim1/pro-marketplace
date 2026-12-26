// The business's own contact phone on its public page (task CONTACT-1, docs/52 section 6): a call button and a
// WhatsApp button, and an anonymous count of each tap so the business sees what its page brings. The phone is the
// business's number, shown only when its owner switched it on; a customer's number is never here (rule R-6).
import type { ProMarketClient } from "@promarket/api-client";

/** `+972502345678` as `050-2345678`; `+97235551234` as `03-5551234`. Anything else as it came. */
export function phoneText(e164: string): string {
  if (!/^\+972\d{8,9}$/.test(e164)) return e164;
  const national = `0${e164.slice(4)}`;
  const prefixLength = national.length === 10 ? 3 : 2;
  return `${national.slice(0, prefixLength)}-${national.slice(prefixLength)}`;
}

export const telHref = (e164: string) => `tel:${e164}`;

/** `https://wa.me/972502345678?text=…`: the number without the plus, and a first line so the message starts itself. */
export function whatsAppHref(e164: string, businessName: string): string {
  const text = `שלום ${businessName}, הגעתי אליכם דרך ProMarket`;
  return `https://wa.me/${e164.replace("+", "")}?text=${encodeURIComponent(text)}`;
}

export type ContactKind = "call" | "whatsapp";

/** Counts a tap. Fire and forget: a failed count never gets in the way of the call. */
export function recordContactClick(api: ProMarketClient, slug: string, kind: ContactKind): void {
  void api
    .POST("/api/v1/public/businesses/{slug}/contact-events", {
      params: { path: { slug } },
      body: { kind },
      keepalive: true,
    })
    .catch(() => {});
}
