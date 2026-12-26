import { useEffect, type ReactNode } from "react";
import { legalDocuments } from "./generated/documents";
import { LegalDocumentView } from "./LegalDocumentView";
import type { LegalMode } from "./types";
import { formatLegalDate, legalVersion } from "./version";

const TITLES = { terms: "תקנון שימוש", privacy: "מדיניות פרטיות" } as const;

/** Keeps a page out of search results while it is a draft (and while it is hidden); restores the head when it goes. */
function useNoIndex(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex";
    document.head.append(meta);
    return () => meta.remove();
  }, [active]);
}

/**
 * `/terms` and `/privacy` in both apps (task LEGAL-1): one Hebrew text from `docs/legal`, its version and effective date,
 * a link to the other text. `published`: a plain reading page. `draft`: the same under a "draft, under legal review" banner
 * and `noindex` (local development, or a build with `VITE_LEGAL_PUBLISHED=draft`). `hidden`: `hidden` is shown instead,
 * with `noindex`: the texts are not shown to the public until a lawyer approves them (docs/legal/README.md).
 */
export function LegalPage({
  kind,
  mode,
  hidden,
  backLink,
}: {
  kind: "terms" | "privacy";
  mode: LegalMode;
  /** What a hidden page shows: the app's own "page not found". */
  hidden: ReactNode;
  /** The way home, in the app's own router link. */
  backLink: ReactNode;
}) {
  const title = TITLES[kind];
  useNoIndex(mode !== "published");
  useEffect(() => {
    if (mode === "hidden") return;
    const before = document.title;
    document.title = `${title} | ProMarket`;
    return () => {
      document.title = before;
    };
  }, [mode, title]);

  if (mode === "hidden") return <>{hidden}</>;
  const document_ = legalDocuments[kind];
  const other =
    kind === "terms" ? { href: "/privacy", label: TITLES.privacy } : { href: "/terms", label: TITLES.terms };
  return (
    <main className="tp-page tp-stack tp-statement tp-legal-page">
      <header className="tp-stack" style={{ gap: 8 }}>
        <span className="tp-eyebrow">ProMarket</span>
        <h1>{title}</h1>
        <p className="tp-muted">
          גרסה <bdi>{legalVersion.version}</bdi>, בתוקף מ־{formatLegalDate(legalVersion.effectiveDate)}.
        </p>
      </header>
      {mode === "draft" && (
        <div role="status" className="tp-banner tp-banner--warning">
          <div>
            <strong>טיוטה, בבדיקה משפטית.</strong> הטקסט הזה עדיין לא אושר על ידי עורך דין ואינו מחייב. מה שמסומן בצהוב
            הוא מקום ריק או נקודה לבדיקה.
          </div>
        </div>
      )}
      <LegalDocumentView document={document_} />
      <p>
        <a href={other.href}>{other.label}</a>
      </p>
      <div>{backLink}</div>
    </main>
  );
}
