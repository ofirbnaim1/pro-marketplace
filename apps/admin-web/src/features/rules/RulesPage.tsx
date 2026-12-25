import { useEffect } from "react";
import { useLocation } from "react-router";
import { ButtonLink, Card, CardTitle } from "../../shared/design-system";
import { useStudio } from "../console/studio";
import { buildLegalMode } from "../legal/legalMode";
import { RULES, RULES_LEAD, RULES_TITLE } from "./rules";

/**
 * `/o/:slug/rules` (task LEGAL-1): "הכללים שלך", a short plain-Hebrew summary of what the business must know, from the
 * terms and the code's real rules. Each item links to the screen where the owner acts and, where the build shows the
 * legal pages, to the clause of the terms. Open to every console member; notices that mention a rule link to its anchor.
 */
export function RulesPage() {
  const { slug } = useStudio();
  const legal = buildLegalMode() !== "hidden";
  const { hash } = useLocation();
  // A notice links to `#pause`, `#reviews` or `#billing`: scroll there once the cards are on screen.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView?.({ block: "start" });
  }, [hash]);
  return (
    <>
      <header>
        <span className="tp-eyebrow">ProMarket</span>
        <h1>{RULES_TITLE}</h1>
        <p className="tp-muted">{RULES_LEAD}</p>
      </header>
      {RULES.map((rule) => (
        <Card key={rule.id} as="section" id={rule.id} aria-labelledby={`${rule.id}-title`} className="tp-stack">
          <CardTitle id={`${rule.id}-title`}>{rule.title}</CardTitle>
          <ul className="tp-stack" style={{ gap: 8, paddingInlineStart: 20, margin: 0 }}>
            {rule.points.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
          <div className="tp-row" style={{ flexWrap: "wrap" }}>
            {rule.links.map((link) => (
              <ButtonLink key={link.to + link.label} to={`/o/${slug}/${link.to}`} variant="secondary" size="sm">
                {link.label}
              </ButtonLink>
            ))}
            {legal && (
              <a href={`/terms#${rule.terms.anchor}`} className="tp-caption">
                {rule.terms.label}
              </a>
            )}
          </div>
        </Card>
      ))}
      {legal && (
        <p className="tp-caption tp-muted">
          הנוסח המלא: <a href="/terms">תקנון</a> ו<a href="/privacy">מדיניות פרטיות</a>.
        </p>
      )}
    </>
  );
}
