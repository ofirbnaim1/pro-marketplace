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
 * The footer at the end of every page with the professionals' page (MKT-1) and the accessibility statement (A11Y-1). Outside the router, so a plain link
 * (the statement is a public page of its own).
 */
export function SiteFooter() {
  return (
    <footer className="tp-site-footer">
      <a href="/pros">לבעלי מקצוע</a>
      <a href="/accessibility">הצהרת נגישות</a>
      <span>
        © <bdi>ProMarket</bdi>
      </span>
    </footer>
  );
}
