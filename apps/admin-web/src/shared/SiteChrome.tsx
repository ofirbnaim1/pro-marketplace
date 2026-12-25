import { isStandalone } from "../app/install";
import { useEffect, type MouseEvent } from "react";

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
 * The footer at the end of every page with the accessibility statement (A11Y-1) and, in a browser, the download page
 * (docs/61). Outside the router, so plain links (both are public pages of their own).
 */
export function SiteFooter() {
  return (
    <footer className="tp-site-footer">
      <a href="/accessibility">הצהרת נגישות</a>
      {!isStandalone() && <a href="/app">הורדת האפליקציה</a>}
      <span>
        © <bdi>ProMarket</bdi>
      </span>
    </footer>
  );
}
