export type InlineToken =
  | { kind: "text"; text: string }
  | { kind: "bold"; text: string }
  | { kind: "link"; text: string; href: string }
  /** A `[placeholder]` or `[לבדיקת עו"ד: ...]` still in a draft. */
  | { kind: "placeholder"; text: string };

const PATTERN = /\*\*([^*]+)\*\*|\[([^\]]+)\]\((\/[a-z-]*)\)|\[([^\]]+)\]/g;

/** Splits a block's text into plain runs, bold runs, links to the apps' own paths and leftover placeholders. */
export function tokenizeInline(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  let last = 0;
  for (const match of text.matchAll(PATTERN)) {
    if (match.index > last) tokens.push({ kind: "text", text: text.slice(last, match.index) });
    if (match[1] !== undefined) tokens.push({ kind: "bold", text: match[1] });
    else if (match[2] !== undefined && match[3] !== undefined)
      tokens.push({ kind: "link", text: match[2], href: match[3] });
    else tokens.push({ kind: "placeholder", text: match[0] });
    last = match.index + match[0].length;
  }
  if (last < text.length) tokens.push({ kind: "text", text: text.slice(last) });
  return tokens;
}

/** "1.2. text" is a numbered clause: the number hangs beside the words. */
export function splitClauseNumber(text: string): { number: string; rest: string } | null {
  const match = /^(\d+(?:\.\d+)+)\.\s+([\s\S]*)$/.exec(text);
  return match ? { number: match[1] ?? "", rest: match[2] ?? "" } : null;
}
