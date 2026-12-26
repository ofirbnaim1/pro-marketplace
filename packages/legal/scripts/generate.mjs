// Generates src/generated/documents.ts from the Hebrew legal drafts in docs/legal (task LEGAL-1).
//   node scripts/generate.mjs               write the file and refresh the content hash in docs/legal/terms-version.json
//   node scripts/generate.mjs --check       fail if the committed file or the hash is out of date (CI)
//   node scripts/generate.mjs --publishable fail while a placeholder, a lawyer note or the draft banner is left in a text
//
// docs/legal/*.he.md stay the one source the lawyer edits. The version id and the effective date in
// docs/legal/terms-version.json are set by a person when the text changes; the hash is computed here. The API embeds
// the same JSON file and records acceptances against it, so an acceptance names the exact text shown.
import { readFile, writeFile } from "node:fs/promises";
import { contentHash, normalize, parseMarkdown, summarize } from "./markdown.mjs";

const legalDir = new URL("../../../docs/legal/", import.meta.url);
const target = new URL("../src/generated/documents.ts", import.meta.url);
const versionFile = new URL("terms-version.json", legalDir);

const sources = [
  { key: "terms", file: "terms-of-use.he.md" },
  { key: "privacy", file: "privacy-policy.he.md" },
];

async function main() {
  const texts = [];
  for (const { key, file } of sources) texts.push({ key, text: await readFile(new URL(file, legalDir), "utf8") });
  const hash = contentHash(texts);

  const version = JSON.parse(await readFile(versionFile, "utf8"));
  const documents = Object.fromEntries(
    texts.map(({ key, text }) => {
      const blocks = parseMarkdown(text);
      const title = blocks.find((block) => block.type === "h1")?.text ?? key;
      return [key, { title, ...summarize(blocks), blocks: blocks.filter((block) => block.type !== "h1") }];
    }),
  );

  const header = `// Generated from docs/legal/*.he.md by \`pnpm --filter @promarket/legal generate\`.
// Do not edit by hand: CI fails when this file differs from the texts.

import type { LegalDocuments } from "../types";

`;
  const generated = `${header}export const legalDocuments: LegalDocuments = ${JSON.stringify(documents, null, 2)};

/** SHA-256 of both texts, as docs/legal/terms-version.json records it. */
export const legalContentHash = ${JSON.stringify(hash)};
`;

  if (process.argv.includes("--publishable")) {
    const left = Object.entries(documents).filter(([, doc]) => doc.placeholders > 0 || doc.draftBanner);
    if (left.length > 0) {
      for (const [key, doc] of left) {
        console.error(
          `${key}: ${doc.placeholders} placeholders or lawyer notes left, draft banner: ${doc.draftBanner}`,
        );
      }
      console.error(
        'Not publishable: fill every [placeholder], resolve every [לבדיקת עו"ד: ...] and remove the draft banner.',
      );
      process.exit(1);
    }
    console.log("legal: the texts have no placeholder and no draft banner.");
    return;
  }

  if (process.argv.includes("--check")) {
    const committed = await readFile(target, "utf8").catch(() => "");
    if (normalize(committed) !== normalize(generated)) {
      console.error("packages/legal/src/generated/documents.ts is out of date with docs/legal/*.he.md.");
      console.error("Run: pnpm --filter @promarket/legal generate, and commit the result.");
      process.exit(1);
    }
    if (version.contentHash !== hash) {
      console.error("docs/legal/terms-version.json: contentHash does not match the texts.");
      console.error(
        "A text changed: set a new `version` and `effectiveDate`, run `pnpm --filter @promarket/legal generate`.",
      );
      process.exit(1);
    }
    console.log("legal: generated documents and the content hash match docs/legal.");
    return;
  }

  await writeFile(target, generated);
  if (version.contentHash !== hash) {
    await writeFile(versionFile, `${JSON.stringify({ ...version, contentHash: hash }, null, 2)}\n`);
    console.log(
      `legal: contentHash updated. If a text changed, also set a new "version" and "effectiveDate" in docs/legal/terms-version.json (current: ${version.version}).`,
    );
  }
  console.log("legal: wrote src/generated/documents.ts");
}

await main();
