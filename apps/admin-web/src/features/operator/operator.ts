import { useQuery } from "@tanstack/react-query";
import { ProMarketApiError, unwrap } from "@promarket/api-client";
import { useEffect, type RefObject } from "react";
import { useApi } from "../../api/ApiProvider";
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

/** The queues the team works through: one place for their numbers, shared by the tabs and the landing page. */
export function useOperatorCounts() {
  const api = useApi();
  const verifications = useQuery({
    queryKey: ["operator-verifications", "pending"],
    queryFn: () =>
      unwrap(api.GET("/api/v1/platform/marketplace/verifications", { params: { query: { status: "pending" } } })),
    retry: false,
  });
  const reports = useQuery({
    queryKey: ["operator-review-reports"],
    queryFn: () => unwrap(api.GET("/api/v1/platform/marketplace/review-reports")),
    retry: false,
  });
  const subscriptions = useQuery({
    queryKey: ["operator", "subscriptions", "all"],
    queryFn: () => unwrap(api.GET("/api/v1/platform/subscriptions", { params: { query: {} } })),
    retry: false,
  });
  const oldest = (dates: (string | null | undefined)[]) => {
    const times = dates.filter((d): d is string => !!d).map((d) => new Date(d).getTime());
    return times.length ? new Date(Math.min(...times)).toISOString() : null;
  };
  return {
    verifications: {
      count: verifications.data?.items.length,
      oldest: oldest(verifications.data?.items.map((i) => i.submittedAt) ?? []),
      error: verifications.error,
    },
    reports: {
      count: reports.data?.items.length,
      oldest: oldest(reports.data?.items.map((i) => i.reports[0]?.createdAt) ?? []),
      error: reports.error,
    },
    subscriptions: {
      count: subscriptions.data?.items.filter((s) => s.state === "past_due" || s.state === "restricted").length,
      error: subscriptions.error,
    },
  };
}

/**
 * Keyboard for a queue (Zendesk and Intercom style): "/" jumps to the search box, J and K (or the arrows) move between
 * the rows' action buttons, which are marked `data-row-action`. Ignored while typing in a field.
 */
export function useQueueKeys(search: RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "/" && target?.matches("input, textarea, select") !== true) {
        event.preventDefault();
        search.current?.focus();
        return;
      }
      if (target?.matches("input, textarea, select, [contenteditable]")) return;
      const move =
        event.key === "j" || event.key === "ArrowDown" ? 1 : event.key === "k" || event.key === "ArrowUp" ? -1 : 0;
      if (!move) return;
      const rows = [...document.querySelectorAll<HTMLElement>("[data-row-action]")];
      if (rows.length === 0) return;
      const at = rows.indexOf(document.activeElement as HTMLElement);
      const next =
        rows[Math.min(rows.length - 1, Math.max(0, at === -1 ? (move > 0 ? 0 : rows.length - 1) : at + move))];
      event.preventDefault();
      next?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [search]);
}

/** "עסק אחד", "5 עסקים". */
export const countText = (count: number, one: string, many: string) => (count === 1 ? one : `${count} ${many}`);
