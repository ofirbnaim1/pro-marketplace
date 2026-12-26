import { useCallback, useSyncExternalStore } from "react";

/** How the results are drawn: cards in a grid, or compact rows. */
export type ViewMode = "grid" | "list";

const KEY = "promarket.directory.view";
const listeners = new Set<() => void>();

function read(): ViewMode | null {
  try {
    const value = window.localStorage.getItem(KEY);
    return value === "grid" || value === "list" ? value : null;
  } catch {
    // Storage blocked (private mode, a locked-down browser): the choice lasts until the page closes.
    return memory;
  }
}
let memory: ViewMode | null = null;

/**
 * The customer's choice of cards or list, kept in this browser. Until they choose, a phone shows rows (more results
 * on the screen) and a computer shows cards.
 */
export function useViewMode(phone: boolean): [ViewMode, (mode: ViewMode) => void] {
  const stored = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    read,
    () => null,
  );
  const set = useCallback((mode: ViewMode) => {
    memory = mode;
    try {
      window.localStorage.setItem(KEY, mode);
    } catch {
      // See read(): the in-memory copy is enough.
    }
    for (const listener of listeners) listener();
  }, []);
  return [stored ?? (phone ? "list" : "grid"), set];
}
