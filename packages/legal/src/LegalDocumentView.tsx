import type { ReactNode } from "react";
import { splitClauseNumber, tokenizeInline } from "./inline";
import type { LegalBlock, LegalDocument } from "./types";

function Inline({ text }: { text: string }): ReactNode {
  return tokenizeInline(text).map((token, index) => {
    switch (token.kind) {
      case "bold":
        return <strong key={index}>{token.text}</strong>;
      case "link":
        return (
          <a key={index} href={token.href}>
            {token.text}
          </a>
        );
      case "placeholder":
        // Only a draft still has these; the mark tells the reader (and the lawyer) where a value is missing.
        return (
          <mark key={index} className="tp-legal__placeholder">
            {token.text}
          </mark>
        );
      default:
        return token.text;
    }
  });
}

function Block({ block }: { block: LegalBlock }) {
  switch (block.type) {
    case "h2":
      return (
        <h2 id={block.id}>
          <Inline text={block.text} />
        </h2>
      );
    case "h3":
      return (
        <h3 id={block.id}>
          <Inline text={block.text} />
        </h3>
      );
    case "ul":
      return (
        <ul>
          {block.items.map((item, index) => (
            <li key={index}>
              <Inline text={item} />
            </li>
          ))}
        </ul>
      );
    case "table":
      return (
        <div className="tp-table-wrap">
          <table className="tp-table">
            <thead>
              <tr>
                {block.head.map((cell, index) => (
                  <th key={index} scope="col">
                    <Inline text={cell} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.map((cell, index) => (
                    <td key={index}>
                      <Inline text={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "note":
      return null;
    case "p": {
      const clause = splitClauseNumber(block.text);
      return clause ? (
        <p className="tp-legal__clause">
          <span className="tp-legal__number" dir="ltr">
            {clause.number}
          </span>
          <span>
            <Inline text={clause.rest} />
          </span>
        </p>
      ) : (
        <p>
          <Inline text={block.text} />
        </p>
      );
    }
  }
}

/** A table of contents from the text's numbered headings, for a long reading page. */
function Contents({ blocks }: { blocks: LegalBlock[] }) {
  const headings = blocks.flatMap((block) => (block.type === "h2" ? [block] : []));
  if (headings.length < 4) return null;
  return (
    <nav className="tp-legal__contents" aria-label="תוכן העניינים">
      <ul>
        {headings.map((heading) => (
          <li key={heading.id}>
            <a href={`#${heading.id}`}>{heading.text}</a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * One legal text as a reading page: the numbered clauses, the contents, the tables. The draft banner (a `note` block) is
 * not drawn here; the page puts its own "draft" banner above when the mode is `draft`.
 */
export function LegalDocumentView({ document }: { document: LegalDocument }) {
  return (
    <div className="tp-legal">
      <Contents blocks={document.blocks} />
      {document.blocks.map((block, index) => (
        <Block key={index} block={block} />
      ))}
    </div>
  );
}
