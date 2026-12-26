import { describe, expect, it } from "vitest";
import { splitClauseNumber, tokenizeInline } from "./inline";
import { legalMode } from "./mode";
import { formatLegalDate, legalContentHash, legalDocuments, legalVersion } from "./index";
import { contentHash, parseMarkdown, summarize } from "../scripts/markdown.mjs";

describe("inline marks", () => {
  it("splits bold, own-path links and placeholders", () => {
    expect(tokenizeInline("ראו **תקנון** [מדיניות](/privacy) [שם החברה]")).toEqual([
      { kind: "text", text: "ראו " },
      { kind: "bold", text: "תקנון" },
      { kind: "text", text: " " },
      { kind: "link", text: "מדיניות", href: "/privacy" },
      { kind: "text", text: " " },
      { kind: "placeholder", text: "[שם החברה]" },
    ]);
  });

  it("reads a clause number", () => {
    expect(splitClauseNumber("4.10. שימוש בפרטי לקוחות.")).toEqual({ number: "4.10", rest: "שימוש בפרטי לקוחות." });
    expect(splitClauseNumber("טקסט רגיל")).toBeNull();
  });

  it("writes a Hebrew date", () => {
    expect(formatLegalDate("2026-12-25")).toBe("25 בדצמבר 2026");
  });
});

describe("legal mode", () => {
  it("is hidden unless published, draft or a local development server", () => {
    expect(legalMode({})).toBe("hidden");
    expect(legalMode({ DEV: true })).toBe("draft");
    expect(legalMode({ VITE_LEGAL_PUBLISHED: "true", DEV: false })).toBe("published");
    expect(legalMode({ VITE_LEGAL_PUBLISHED: "draft" })).toBe("draft");
    expect(legalMode({ VITE_LEGAL_PUBLISHED: "false", DEV: true })).toBe("hidden");
  });
});

describe("the generated texts", () => {
  it("parses headings, clauses, lists, tables and the draft banner", () => {
    const blocks = parseMarkdown(
      "# כותרת\n\n> טיוטה\n\n## 1. סעיף\n\n1.1. פסקה [מקום] עם [קישור](privacy-policy.he.md).\n\n- א\n- ב\n  המשך\n\n| א | ב |\n|---|---|\n| 1 | 2 |\n",
    );
    expect(blocks.map((block) => block.type)).toEqual(["h1", "note", "h2", "p", "ul", "table"]);
    expect(blocks[2]).toMatchObject({ id: "s1" });
    expect(blocks[3]).toMatchObject({ text: "1.1. פסקה [מקום] עם [קישור](/privacy)." });
    expect(blocks[4]).toMatchObject({ items: ["א", "ב המשך"] });
    expect(blocks[5]).toMatchObject({ head: ["א", "ב"], rows: [["1", "2"]] });
    expect(summarize(blocks)).toEqual({ placeholders: 1, lawyerNotes: 0, draftBanner: true });
  });

  it("hashes the same text to the same value whatever the line endings", () => {
    expect(contentHash([{ key: "a", text: "x\r\ny" }])).toBe(contentHash([{ key: "a", text: "x\ny" }]));
  });

  it("ships both documents with the version the API checks", () => {
    expect(legalDocuments.terms.blocks.length).toBeGreaterThan(20);
    expect(legalDocuments.privacy.blocks.some((block) => block.type === "table")).toBe(true);
    expect(legalVersion.version).toMatch(/^[a-z0-9._-]{1,40}$/);
    expect(legalVersion.contentHash).toBe(legalContentHash);
  });
});
