import type { LegalMode } from "./types";

/**
 * Whether the terms and privacy pages, their footer links and the acceptance gate are on (docs/legal/README.md).
 * `VITE_LEGAL_PUBLISHED=true` is for the lawyer-approved texts; `draft` shows them with a "draft, under legal review"
 * banner and no search indexing (a development environment the owner and the lawyer read); unset or `false` hides them,
 * except on a local development server (`DEV`), which behaves as `draft` so the flows can be built and tested.
 */
export function legalMode(env: { VITE_LEGAL_PUBLISHED?: string; DEV?: boolean } = {}): LegalMode {
  const value = (env.VITE_LEGAL_PUBLISHED ?? "").trim().toLowerCase();
  if (value === "true") return "published";
  if (value === "draft") return "draft";
  if (value === "false") return "hidden";
  return env.DEV ? "draft" : "hidden";
}
