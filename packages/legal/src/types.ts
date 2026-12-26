/** One block of a legal text, as `scripts/markdown.mjs` writes it. Inline marks are `**bold**` and `[label](/path)`. */
export type LegalBlock =
  | { type: "h2" | "h3"; text: string; id: string }
  | { type: "p" | "note"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "table"; head: string[]; rows: string[][] };

export interface LegalDocument {
  title: string;
  /** Square-bracket placeholders and lawyer notes still in the text (none left = publishable). */
  placeholders: number;
  lawyerNotes: number;
  /** The draft banner (a quoted block) is still in the source file. */
  draftBanner: boolean;
  blocks: LegalBlock[];
}

export interface LegalDocuments {
  terms: LegalDocument;
  privacy: LegalDocument;
}

/** What the apps do with the legal pages (docs/legal/README.md, "Publishing"). */
export type LegalMode = "published" | "draft" | "hidden";
