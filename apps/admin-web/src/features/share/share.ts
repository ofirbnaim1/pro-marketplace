import { unwrap } from "@promarket/api-client";
import { useQuery } from "@tanstack/react-query";
import qrcode from "qrcode-generator";
import { useApi } from "../../api/ApiProvider";
import { useStudio } from "../console/studio";

/** The page's rating as the badge shows it. */
export interface BadgeRating {
  count: number;
  overall: number | null;
}

/** The one-line invitation a professional sends with the link: the first thing customers read. */
export function whatsappText(businessName: string, url: string): string {
  return `היי! אפשר לראות את ${businessName} ואת הביקורות של לקוחות על ProMarket, ולפנות אלינו ישירות מהדף: ${url}`;
}

export const whatsappHref = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;

/** "★ 4.8 · 23 ביקורות ב־ProMarket", or an invitation while the business has no reviews yet. */
export function badgeLine(rating: BadgeRating | undefined): string {
  if (!rating || rating.count === 0 || rating.overall === null) return "מוזמנים לראות אותנו ב־ProMarket";
  const reviews = rating.count === 1 ? "ביקורת אחת" : `${rating.count} ביקורות`;
  return `★ ${rating.overall.toFixed(1)} · ${reviews} ב־ProMarket`;
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A small self-contained link a professional can paste into a website, an e-mail signature or a profile. */
export function badgeHtml(url: string, line: string): string {
  return (
    `<a href="${escapeHtml(url)}" target="_blank" rel="noopener" dir="rtl" ` +
    `style="display:inline-block;padding:8px 14px;border:1px solid #d9d2c5;border-radius:999px;` +
    `font-family:system-ui,sans-serif;font-size:14px;color:#2b2b2b;text-decoration:none;background:#fffdf8">` +
    `${escapeHtml(line)}</a>`
  );
}

/** The QR as a PNG for print or a vehicle sticker: black on white, a four-module quiet zone, 12 pixels a module. */
export function qrPngBlob(value: string, moduleSize = 12): Promise<Blob> {
  const code = qrcode(0, "M");
  code.addData(value);
  code.make();
  const count = code.getModuleCount();
  const size = (count + 8) * moduleSize;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return Promise.reject(new Error("canvas unavailable"));
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, size, size);
  context.fillStyle = "#000000";
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (code.isDark(row, col))
        context.fillRect((col + 4) * moduleSize, (row + 4) * moduleSize, moduleSize, moduleSize);
    }
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("png failed"))), "image/png"),
  );
}

/** The rating from the reviews list's first page: published reviews only, the same figures the public page shows. */
export function useBusinessRating() {
  const api = useApi();
  const { organizationId } = useStudio();
  return useQuery({
    queryKey: ["business-rating", organizationId],
    queryFn: async () => {
      const page = await unwrap(
        api.GET("/api/v1/organizations/{organizationId}/business/reviews", {
          params: { path: { organizationId }, query: {} },
        }),
      );
      return page.rating;
    },
  });
}
