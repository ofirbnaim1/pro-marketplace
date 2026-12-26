import { legalVersion } from "@promarket/legal/gate";
import { useEffect } from "react";
import { ButtonLink, Card, CardTitle } from "../../shared/design-system";
import { buildLegalMode } from "../legal/legalMode";
import { HOW_IT_WORKS, HOW_IT_WORKS_LEAD, HOW_IT_WORKS_TITLE } from "./howItWorks";

/**
 * `/how-it-works` (task LEGAL-1): the customer's rules in plain Hebrew, linked from the header, the footer, the contact
 * form and the review form. Public; the Pages worker pre-renders the same text. The full terms and privacy policy are
 * linked only where the build shows them (`VITE_LEGAL_PUBLISHED`).
 */
export function HowItWorksPage() {
  const legal = buildLegalMode() !== "hidden";
  useEffect(() => {
    const before = document.title;
    document.title = `${HOW_IT_WORKS_TITLE} | ProMarket`;
    return () => {
      document.title = before;
    };
  }, []);
  return (
    <main className="tp-page tp-stack tp-statement">
      <header className="tp-stack" style={{ gap: 8 }}>
        <span className="tp-eyebrow">ProMarket</span>
        <h1>{HOW_IT_WORKS_TITLE}</h1>
        <p className="tp-muted">{HOW_IT_WORKS_LEAD}</p>
      </header>
      {HOW_IT_WORKS.map((section) => (
        <Card
          key={section.id}
          as="section"
          id={section.id}
          aria-labelledby={`${section.id}-title`}
          className="tp-stack"
        >
          <CardTitle id={`${section.id}-title`}>{section.title}</CardTitle>
          {section.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </Card>
      ))}
      {legal && (
        <p className="tp-caption tp-muted">
          הנוסח המלא: <a href="/terms">תקנון</a> ו<a href="/privacy">מדיניות פרטיות</a> (גרסה{" "}
          <bdi>{legalVersion.version}</bdi>
          ).
        </p>
      )}
      <div>
        <ButtonLink to="/" variant="secondary">
          חזרה לדף הבית
        </ButtonLink>
      </div>
    </main>
  );
}
