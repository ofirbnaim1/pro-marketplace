import { legalContentHash, legalDocuments } from "./generated/documents";

export { legalDocuments, legalContentHash };
export { splitClauseNumber, tokenizeInline } from "./inline";
export type { InlineToken } from "./inline";
export { legalMode } from "./mode";
export { LegalDocumentView } from "./LegalDocumentView";
export { LegalPage } from "./LegalPage";
export { TermsGateScreen } from "./TermsGateScreen";
export type { LegalBlock, LegalDocument, LegalDocuments, LegalMode } from "./types";
export { formatLegalDate, legalVersion } from "./version";
