import { ProMarketApiError } from "@promarket/api-client";
import { errorMessage } from "../../api/errors";
import { formatInstantTime } from "../../shared/utilities/dates";

/** A refusal from the platform routes: not signed in as an operator, or not a registered one. */
export function operatorError(error: unknown, fallback: string): string {
  if (error instanceof ProMarketApiError && (error.status === 401 || error.code === "operator.not_registered"))
    return "המסך הזה לצוות ProMarket בלבד. התחברו עם חשבון מפעיל רשום.";
  return errorMessage(error, fallback);
}

export const when = (iso: string | null) => (iso ? formatInstantTime(iso) : "—");

/** Whole days since <paramref name="iso"/>: operators decide reports within 3 (docs/55 section 6). */
export const daysSince = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
