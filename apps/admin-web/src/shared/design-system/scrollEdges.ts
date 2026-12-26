import { useEffect, useRef } from "react";

/**
 * Marks a horizontally scrollable row with `data-more-left` / `data-more-right` while tabs hide beyond that physical
 * edge, so the stylesheet can fade it ("there is more this way"). Works in both directions of writing.
 */
export function useScrollEdges<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => {
      const max = element.scrollWidth - element.clientWidth;
      const rtl = getComputedStyle(element).direction === "rtl";
      const hiddenLeft = Math.max(0, rtl ? element.scrollLeft + max : element.scrollLeft);
      const hiddenRight = Math.max(0, max - hiddenLeft);
      element.toggleAttribute("data-more-left", hiddenLeft > 2);
      element.toggleAttribute("data-more-right", hiddenRight > 2);
    };
    update();
    element.addEventListener("scroll", update, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(element);
    return () => {
      element.removeEventListener("scroll", update);
      observer?.disconnect();
    };
  }, []);
  return ref;
}
