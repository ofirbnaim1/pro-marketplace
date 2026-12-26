// The small part of the package the first screen needs (the acceptance screen, the mode and the version), without the
// two long texts, which only /terms and /privacy load (the bundle budget of each app).
export { legalMode } from "./mode";
export { TermsGateScreen } from "./TermsGateScreen";
export type { LegalMode } from "./types";
export { formatLegalDate, legalVersion } from "./version";
