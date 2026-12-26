// The parts of the legal generator the tests reach: Markdown to blocks, what is left to fill in, and the content hash.
import { createHash } from "node:crypto";

// Compare without line endings, so a Windows checkout (CRLF) matches CI (LF).
export const normalize = (text) => text.replace(/\r\n/g, "\n");

/** Links between the drafts become the apps' own paths. */
const LINKS = {
  "terms-of-use.he.md": "/terms",
  "privacy-policy.he.md": "/privacy",
  "./terms-of-use.he.md": "/terms",
  "./privacy-policy.he.md": "/privacy",
};

/** `[text](target)` inside a line, as written in the drafts. */
const LINK = /\[([^\]]+)\]\(([^)\s]+)\)/g;

/** A square-bracket placeholder ("[שם החברה]") or lawyer note ("[לבדיקת עו"ד: ...]"), links excluded. */
const PLACEHOLDER = /\[(?![^\]]*\]\()[^\]]+\]/g;

function inline(text) {
  return text.replace(LINK, (match, label, href) => (LINKS[href] ? `[${label}](${LINKS[href]})` : label));
}

/** Markdown to blocks: the few constructs the drafts use (headings, paragraphs, bullet lists, tables, quotes). */
export function parseMarkdown(markdown) {
  const lines = normalize(markdown).split("\n");
  const blocks = [];
  let paragraph = [];
  let list = null;
  let table = null;
  let quote = null;
  const flush = () => {
    if (paragraph.length) blocks.push({ type: "p", text: inline(paragraph.join(" ")) });
    if (list) blocks.push({ type: "ul", items: list.map(inline) });
    if (table) {
      const [head, ...rows] = table;
      blocks.push({ type: "table", head: head.map(inline), rows: rows.map((row) => row.map(inline)) });
    }
    if (quote) blocks.push({ type: "note", text: inline(quote.join(" ")) });
    paragraph = [];
    list = null;
    table = null;
    quote = null;
  };
  const cells = (line) =>
    line
      .trim()
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((cell) => cell.trim());
  for (const raw of lines) {
    const line = raw.trimEnd();
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ type: `h${heading[1].length}`, text: inline(heading[2].trim()) });
    } else if (line.trim() === "") {
      flush();
    } else if (line.startsWith(">")) {
      if (!quote) flush();
      quote = [...(quote ?? []), line.replace(/^>\s?/, "").trim()].filter((part) => part !== "");
    } else if (line.startsWith("|")) {
      if (!table) flush();
      if (/^\|[\s|:-]+\|$/.test(line)) continue;
      table = [...(table ?? []), cells(line)];
    } else if (/^-\s+/.test(line)) {
      if (!list) flush();
      list = [...(list ?? []), line.replace(/^-\s+/, "").trim()];
    } else if (list && /^\s+\S/.test(raw)) {
      list[list.length - 1] += ` ${line.trim()}`;
    } else {
      if (list || table || quote) flush();
      paragraph.push(line.trim());
    }
  }
  flush();
  return addIds(blocks);
}

/** Headings get a stable id from their number ("## 4. ..." is `s4`, "### 2.1. ..." is `s2-1`), else their position. */
function addIds(blocks) {
  let position = 0;
  return blocks.map((block) => {
    if (!/^h[1-3]$/.test(block.type)) return block;
    position += 1;
    const number = /^(\d+(?:\.\d+)*)\./.exec(block.text);
    return { ...block, id: number ? `s${number[1].replace(/\./g, "-")}` : `h-${position}` };
  });
}

/** The text of a block, for counting what is left to fill in before publishing. */
function textOf(block) {
  switch (block.type) {
    case "ul":
      return block.items.join("\n");
    case "table":
      return [block.head, ...block.rows].flat().join("\n");
    default:
      return block.text;
  }
}

export function summarize(blocks) {
  const body = blocks.filter((block) => block.type !== "note");
  const placeholders = body.flatMap((block) => textOf(block).match(PLACEHOLDER) ?? []);
  return {
    placeholders: placeholders.length,
    lawyerNotes: placeholders.filter((placeholder) => placeholder.startsWith("[לבדיקת עו")).length,
    draftBanner: blocks.some((block) => block.type === "note"),
  };
}

/** The hash both texts hash to, over their line-ending-normalized bytes in a fixed order. */
export function contentHash(texts) {
  const hash = createHash("sha256");
  for (const { key, text } of texts) hash.update(`${key}\n${normalize(text)}\n`);
  return hash.digest("hex");
}
