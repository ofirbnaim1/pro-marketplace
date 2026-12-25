import { legalMode, type LegalMode } from "@promarket/legal/gate";

/**
 * Whether the terms and privacy pages, their footer links and the acceptance screen are on in this build
 * (`VITE_LEGAL_PUBLISHED`: `true`, `draft` or off; a local dev server shows the draft). Read at call time so a test can
 * set it. docs/legal/README.md, "Publishing".
 */
export function buildLegalMode(env: Pick<ImportMetaEnv, "VITE_LEGAL_PUBLISHED" | "DEV"> = import.meta.env): LegalMode {
  return legalMode({ VITE_LEGAL_PUBLISHED: env.VITE_LEGAL_PUBLISHED, DEV: env.DEV });
}
