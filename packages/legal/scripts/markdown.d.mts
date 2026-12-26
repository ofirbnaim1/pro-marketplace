export function normalize(text: string): string;
export function parseMarkdown(
  markdown: string,
): { type: string; text?: string; id?: string; items?: string[]; head?: string[]; rows?: string[][] }[];
export function summarize(blocks: { type: string }[]): {
  placeholders: number;
  lawyerNotes: number;
  draftBanner: boolean;
};
export function contentHash(texts: { key: string; text: string }[]): string;
