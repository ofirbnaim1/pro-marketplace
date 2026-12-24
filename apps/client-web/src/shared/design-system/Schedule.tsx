import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink } from "react-router";
import { formatDate, type IsoDate } from "../utilities/dates";
import { cx } from "./cx";
import { Icon, type IconName } from "./Icon";

export interface TabBarLink {
  to: string;
  label: string;
  icon: IconName;
  /** A count on the link, e.g. unread conversations; nothing is shown at 0. */
  count?: { value: number; label: string };
}

function LinkCount({ count }: { count: TabBarLink["count"] }) {
  if (!count || count.value <= 0) return null;
  return (
    <span className="tp-chip tp-chip--count" role="img" aria-label={count.label}>
      {count.value > 99 ? "99+" : count.value}
    </span>
  );
}

export interface TabBarProps {
  items: readonly TabBarLink[];
  /** The raised middle button, e.g. booking a class. */
  action?: TabBarLink;
  label?: string;
}

/** The phone app's bottom navigation, fixed to the screen; the current page gets aria-current. */
export function TabBar({ items, action, label = "ניווט" }: TabBarProps) {
  const middle = Math.ceil(items.length / 2);
  const compact = useCompactOnScroll();
  const link = (item: TabBarLink) => (
    <NavLink key={item.to} to={item.to} end className="tp-tabbar__item">
      <Icon name={item.icon} />
      <span>{item.label}</span>
      <LinkCount count={item.count} />
    </NavLink>
  );
  return (
    <nav className={cx("tp-tabbar tp-tabbar--fixed", compact && "tp-tabbar--compact")} aria-label={label}>
      {items.slice(0, middle).map(link)}
      {action && (
        <Link to={action.to} className="tp-tabbar__fab" aria-label={action.label}>
          <Icon name={action.icon} />
        </Link>
      )}
      {items.slice(middle).map(link)}
    </nav>
  );
}

/**
 * The floating tab bar gives the page room while it scrolls down and comes back as soon as it scrolls up (P1, as
 * iOS does). Labels stay in the accessibility tree; only their text is hidden.
 */
function useCompactOnScroll(): boolean {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (Math.abs(y - last) < 8) return;
      setCompact(y > 80 && y > last);
      last = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return compact;
}

export interface SideNavProps extends TabBarProps {
  /** Above the links, e.g. the studio's name. */
  header?: ReactNode;
}

/**
 * The tab bar's links as a column at the start, for a computer or a tablet held sideways: each label beside its icon,
 * and the main action as a full-width button under them.
 */
export function SideNav({ items, action, label = "ניווט", header }: SideNavProps) {
  return (
    <nav className="tp-sidenav" aria-label={label}>
      {header}
      <div className="tp-nav">
        {items.map((item) => (
          <NavLink key={item.to} to={item.to} end className="tp-nav__item">
            <Icon name={item.icon} />
            {item.label}
            <LinkCount count={item.count} />
          </NavLink>
        ))}
      </div>
      {action && (
        <Link to={action.to} className="tp-btn tp-btn--block">
          <Icon name={action.icon} />
          {action.label}
        </Link>
      )}
    </nav>
  );
}

/** "14.10", the short date for lists. */
export function shortDate(iso: IsoDate): string {
  return formatDate(iso).slice(0, 5);
}
