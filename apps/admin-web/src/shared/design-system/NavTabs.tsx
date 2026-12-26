import { NavLink } from "react-router";
import { CountBadge } from "./Chip";
import { cx } from "./cx";
import { useScrollEdges } from "./scrollEdges";

export interface NavTab {
  to: string;
  label: string;
  /** A number beside the label (how many wait); hidden at 0. */
  count?: number;
  /** What is counted, read instead of the bare number: "3 עסקים ממתינים". */
  countLabel?: string;
}

export interface NavTabsProps {
  tabs: readonly NavTab[];
  /** The row's accessible name, e.g. "ניהול הצוות". */
  label: string;
  className?: string;
}

/**
 * The tab row for pages that are routes (the team's members, invitations and roles; the operator's queues): the same
 * look as {@link Tabs}, each tab a link, the current page the selected tab. One row that scrolls sideways on a phone,
 * with a fade at the edge that has more.
 */
export function NavTabs({ tabs, label, className }: NavTabsProps) {
  const row = useScrollEdges<HTMLElement>();
  return (
    <nav ref={row} aria-label={label} className={cx("tp-tabs", className)}>
      {tabs.map((tab) => (
        <NavLink key={tab.to} to={tab.to} end className="tp-tab">
          {tab.label}
          {tab.count !== undefined && tab.count > 0 && (
            <CountBadge count={tab.count} label={tab.countLabel ?? String(tab.count)} />
          )}
        </NavLink>
      ))}
    </nav>
  );
}
