import { ProMarketApiError } from "@promarket/api-client";
import { errorMessage } from "../../api/errors";
import { formatInstantTime } from "../../shared/utilities/dates";

/**
 * A refusal from the platform routes. A 401 also signs the operator out, and the routes then send them back to
 * /operator/login (task OPS-1); `operator.not_registered` is an operator-pool sign-in with no row in
 * platform_admin.operators (docs/26 section 9).
 */
export function operatorError(error: unknown, fallback: string): string {
  if (error instanceof ProMarketApiError && error.code === "operator.not_registered")
    return "החשבון הזה עדיין לא רשום כמפעיל ProMarket. פנו לבעלים של ProMarket כדי לרשום אותו.";
  if (error instanceof ProMarketApiError && error.status === 401)
    return "המסך הזה לצוות ProMarket בלבד. התחברו עם חשבון צוות.";
  return errorMessage(error, fallback);
}

export const when = (iso: string | null) => (iso ? formatInstantTime(iso) : "—");

/** Whole days since <paramref name="iso"/>: operators decide reports within 3 (docs/55 section 6). */
export const daysSince = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
