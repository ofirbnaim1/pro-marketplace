import { isStandalone } from "../app/install";
import { useEffect, type MouseEvent } from "react";
import { buildLegalMode } from "../features/legal/legalMode";

/**
 * "Skip to the main content" (WCAG 2.4.1, IS 5568): the first Tab stop of every page. Every screen draws its own
 * `<main>`; the link names the current one `#main` (so the link has a real target) and moves focus there when pressed.
 */
export function SkipLink() {
  useEffect(() => {
    const name = () => {
      const main = document.querySelector("main");
      if (main && !main.id) main.id = "main";
    };
    name();
    const observer = new MutationObserver(name);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  const skip = (event: MouseEvent<HTMLAnchorElement>) => {
    const main = document.querySelector<HTMLElement>("main");
    if (!main) return;
    event.preventDefault();
    if (!main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");
    main.focus();
    main.scrollIntoView?.();
  };
  return (
    <a href="#main" className="tp-skip-link" onClick={skip}>
      דלג לתוכן הראשי
    </a>
  );
}

/**
 * The footer at the end of every page with the professionals' page (MKT-1), how it works for customers, the terms and privacy pages (LEGAL-1, only where the build shows them) and the accessibility statement (A11Y-1). Outside the router, so a plain link
 * (the statement is a public page of its own).
 * In a browser it also links the download page (docs/61), a public page of its own.
 */
export function SiteFooter() {
  const legal = buildLegalMode() !== "hidden";
  return (
    <footer className="tp-site-footer">
      <a href="/pros">לבעלי מקצוע</a>
      <a href="/how-it-works">איך זה עובד</a>
      {legal && <a href="/terms">תקנון</a>}
      {legal && <a href="/privacy">מדיניות פרטיות</a>}
      <a href="/accessibility">הצהרת נגישות</a>
      {!isStandalone() && <a href="/app">הורדת האפליקציה</a>}
      <span>
        © <bdi>ProMarket</bdi>
      </span>
    </footer>
  );
}
