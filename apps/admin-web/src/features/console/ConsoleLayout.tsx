import { Suspense, useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Link, NavLink, Outlet, useLocation, useParams } from "react-router";
import { consoleStudios, membershipRoleName, permissionsOf, useAccount } from "../../account/account";
import { useAuth } from "../../auth/AuthProvider";
import { ScreenSkeleton } from "../../app/lazyScreen";
import {
  Button,
  ButtonLink,
  CountBadge,
  EmptyState,
  Icon,
  IconButton,
  cx,
  type IconName,
} from "../../shared/design-system";
import { useMediaQuery, WIDE_SCREEN } from "../../shared/useMediaQuery";
import { inquiriesPermission, useBusinessInquiries, waitingText } from "../inquiries/inquiries";
import { IncomingTransferBanner } from "../ownership/Ownership";
import { securityPath } from "../security/securityPath";
import { CommandPalette, CommandPaletteProvider, useCommandPalette } from "./CommandPalette";
import styles from "./console.module.css";
import { ConsoleNotices } from "./ConsoleNotices";
import { StudioContext, type Studio } from "./studio";

interface Section {
  to: string;
  label: string;
  icon: IconName;
  /** Shown only to members who hold it, or any one of them. */
  permission: string | readonly string[];
  /** On the bottom bar of a phone or an upright tablet, under this shorter name. */
  quick?: string;
  /** Shows the inbox's unread conversations beside the link (task M-5). */
  counted?: boolean;
  /** Only on the Team plan, the one with a real team (more than an owner and two helpers, docs/53 section 2). */
  teamOnly?: boolean;
  /** Other pages of the same group: the item stays selected while one of them is open. */
  alsoActive?: readonly string[];
}

const sections: Section[] = [
  // A placeholder until the professional's own screens (docs/51 section 3.2); every console member opens it.
  { to: "today", label: "לוח הבקרה", icon: "home", permission: "members.view", quick: "לוח" },
  {
    to: "inquiries",
    label: "פניות מלקוחות",
    icon: "mail",
    permission: "inquiries.manage",
    quick: "פניות",
    counted: true,
  },
  // The business page (task M-2 console): the owner's.
  { to: "business", label: "דף העסק", icon: "edit", permission: "marketplace.page.edit", quick: "דף העסק" },
  // The team is one item; its members, invitations and roles are tabs inside (TeamTabs), so the menu stays short.
  {
    to: "",
    label: "הצוות",
    icon: "users",
    permission: "members.view",
    quick: "הצוות",
    alsoActive: ["invitations", "roles"],
  },
  // The business's customers (one name everywhere: the inbox says לקוחות too).
  { to: "people", label: "לקוחות", icon: "user", permission: "people.view", quick: "לקוחות" },
  // Reviews and verification (docs/55, task M-8): the owner's.
  { to: "reviews", label: "ביקורות", icon: "star", permission: "marketplace.reviews.reply", quick: "ביקורות" },
  { to: "verification", label: "אימות העסק", icon: "shield", permission: "marketplace.page.edit" },
  { to: "audit", label: "יומן פעולות", icon: "list", permission: "audit.view" },
  { to: "billing", label: "המנוי שלי", icon: "credit-card", permission: "billing.view" },
  { to: "settings", label: "הגדרות", icon: "settings", permission: "organization.settings.manage", quick: "הגדרות" },
];

/** The bottom bar's order: what the professional opens most from a phone; the first four the member may open. */
const quickOrder = ["today", "inquiries", "business", "reviews", "", "people", "settings"];

/** `/o/:slug/*`: the studio from the URL, its navigation, and the page. */
export function ConsoleLayout() {
  const { slug } = useParams();
  const me = useAccount();
  const studios = consoleStudios(me);
  const membership = studios.find((candidate) => candidate.organization.slug === slug);

  if (!membership) {
    return (
      <main className="tp-page">
        <EmptyState
          title="העסק לא נמצא"
          titleAs="h1"
          icon="info"
          action={
            <ButtonLink to="/select-organization" variant="secondary">
              לרשימת העסקים
            </ButtonLink>
          }
        >
          ייתכן שהכתובת שגויה, או שאין לך גישה לניהול העסק הזה.
        </EmptyState>
      </main>
    );
  }

  const permissions = permissionsOf(membership);
  const studio: Studio = {
    organizationId: membership.organization.id,
    slug: membership.organization.slug,
    displayName: membership.organization.displayName,
    membership,
    can: (permission) => permissions.has(permission),
  };

  return (
    <StudioContext.Provider value={studio}>
      <ConsoleFrame studio={studio} switchable={studios.length > 1} />
    </StudioContext.Provider>
  );
}

/**
 * On a computer or a tablet held sideways the menu stays at the start and the page sits beside it. Narrower (a phone,
 * an upright tablet) the page takes the whole width under a top bar, the most used sections sit on a bottom bar, and
 * the full menu slides in from the top bar's menu button or the bottom bar's "עוד" (D15, #317).
 */
function ConsoleFrame({ studio, switchable }: { studio: Studio; switchable: boolean }) {
  const { client } = useAuth();
  const wide = useMediaQuery(WIDE_SCREEN, true);
  const [menuOpen, setMenuOpen] = useState(false);
  const palette = useCommandPalette();
  const { setOpen: setPaletteOpen } = palette;
  const openPalette = useCallback(() => setPaletteOpen(true), [setPaletteOpen]);
  // A tablet turned sideways while the menu is open keeps the menu on screen, so it is no longer "open".
  const open = !wide && menuOpen;
  const opener = useRef<HTMLElement | null>(null);
  const menu = useRef<HTMLElement>(null);
  // Set when the menu closes by its close button, Escape or the scrim, which hand focus back to the opener.
  const refocus = useRef(false);

  const openMenu = (event: MouseEvent<HTMLElement>) => {
    opener.current = event.currentTarget;
    setMenuOpen(true);
  };

  const closeMenu = () => {
    refocus.current = true;
    setMenuOpen(false);
  };

  useEffect(() => {
    if (!open) {
      // Only once the close is on screen: until then the opener's bar is inert, and a browser ignores focus() there.
      if (refocus.current) opener.current?.focus();
      refocus.current = false;
      return;
    }
    menu.current?.focus();
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      refocus.current = true;
      setMenuOpen(false);
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [open]);

  const team = isTeamPlan(studio);
  const visible = sections.filter(
    (section) =>
      (!section.teamOnly || team) &&
      (typeof section.permission === "string"
        ? studio.can(section.permission)
        : section.permission.some((permission) => studio.can(permission))),
  );
  const unread =
    useBusinessInquiries(studio.organizationId, studio.can(inquiriesPermission)).data?.unreadConversations ?? 0;
  const count = (section: Section) =>
    section.counted && unread > 0 ? <CountBadge count={unread} label={waitingText(unread)} /> : null;
  const quick = quickOrder
    .map((to) => visible.find((section) => section.to === to))
    .filter((section): section is Section => section !== undefined)
    .slice(0, 4);

  return (
    <div className={styles.frame}>
      {!wide && (
        <header className="tp-appbar" inert={open}>
          <IconButton
            icon="menu"
            label="התפריט של העסק"
            aria-expanded={open}
            aria-controls="console-menu"
            onClick={openMenu}
          />
          <span className="tp-appbar__title">
            <StudioLogo studio={studio} />
            <span>{studio.displayName}</span>
          </span>
          <IconButton icon="search" label="חיפוש" onClick={() => palette.setOpen(true)} />
        </header>
      )}

      {open && <div className={cx("tp-scrim", styles.scrim)} aria-hidden="true" onClick={closeMenu} />}

      <aside
        id="console-menu"
        ref={menu}
        className={cx(styles.side, !wide && "tp-drawer")}
        data-open={open || undefined}
        aria-label={wide ? undefined : "התפריט של העסק"}
        tabIndex={wide ? undefined : -1}
      >
        <div className={styles.sideHead}>
          <div className={`tp-card tp-card--sm ${styles.studio}`}>
            <StudioLogo studio={studio} />
            <span className={styles.studioName}>
              <strong>{studio.displayName}</strong>
              <span className="tp-caption tp-muted">{membershipRoleName(studio.membership)}</span>
            </span>
          </div>
          {!wide && <IconButton icon="close" label="סגירת התפריט" onClick={closeMenu} />}
        </div>
        {wide && (
          <button type="button" className={styles.search} onClick={() => palette.setOpen(true)}>
            <Icon name="search" />
            <span>חיפוש</span>
            <kbd className="tp-kbd" dir="ltr">
              Ctrl K
            </kbd>
          </button>
        )}
        <nav className="tp-nav" aria-label="ניהול העסק">
          {visible.map((section) => (
            <SectionLink key={section.to} section={section} slug={studio.slug} onNavigate={() => setMenuOpen(false)}>
              <Icon name={section.icon} />
              {section.label}
              {count(section)}
            </SectionLink>
          ))}
        </nav>
        <div className="tp-stack" style={{ gap: 4 }}>
          {switchable && (
            <ButtonLink to="/select-organization" variant="ghost" size="sm" icon="home">
              החלפת עסק
            </ButtonLink>
          )}
          <ButtonLink to="help" variant="ghost" size="sm" icon="info" onClick={() => setMenuOpen(false)}>
            עזרה ויצירת קשר
          </ButtonLink>
          <ButtonLink to={securityPath} variant="ghost" size="sm" icon="shield">
            אבטחת החשבון
          </ButtonLink>
          <Button variant="ghost" size="sm" icon="log-out" onClick={() => client?.signOut()}>
            התנתקות
          </Button>
        </div>
      </aside>

      <div className={styles.content} inert={open}>
        <ConsoleNotices />
        <IncomingTransferBanner />
        <CommandPaletteProvider value={openPalette}>
          <Suspense fallback={<ScreenSkeleton inConsole />}>
            <Outlet />
          </Suspense>
        </CommandPaletteProvider>
      </div>

      {palette.open && <CommandPalette sections={visible} onClose={() => palette.setOpen(false)} />}

      {!wide && (
        <nav className={cx("tp-tabbar tp-tabbar--fixed", styles.tabbar)} aria-label="קיצורי דרך" inert={open}>
          {quick.map((section) => (
            <SectionLink key={section.to} section={section} slug={studio.slug} tabbar>
              <Icon name={section.icon} />
              <span>{section.quick}</span>
              {count(section)}
            </SectionLink>
          ))}
          <button
            type="button"
            className="tp-tabbar__item"
            aria-expanded={open}
            aria-controls="console-menu"
            onClick={openMenu}
          >
            <Icon name="menu" />
            עוד
          </button>
        </nav>
      )}
    </div>
  );
}

/** A menu link; a grouped item (the team) also stays selected on the pages that are tabs inside it. */
function SectionLink({
  section,
  slug,
  tabbar = false,
  onNavigate,
  children,
}: {
  section: Section;
  slug: string;
  tabbar?: boolean;
  onNavigate?: () => void;
  children: ReactNode;
}) {
  const { pathname } = useLocation();
  const className = tabbar ? "tp-tabbar__item" : "tp-nav__item";
  if (!section.alsoActive) {
    return (
      <NavLink to={section.to} end className={className} onClick={onNavigate}>
        {children}
      </NavLink>
    );
  }
  const base = `/o/${slug}`;
  const active = [section.to, ...section.alsoActive].some((to) => pathname === (to ? `${base}/${to}` : base));
  return (
    <Link to={section.to} className={className} aria-current={active ? "page" : undefined} onClick={onNavigate}>
      {children}
    </Link>
  );
}

function StudioLogo({ studio }: { studio: Studio }) {
  return (
    <span className="tp-rail__logo tp-rail__logo--sm" aria-hidden="true">
      {studio.displayName.charAt(0)}
    </span>
  );
}

/** The Team plan lets more than three people in (`staff.max` counts the owner, docs/53 section 2). */
export function isTeamPlan(studio: Studio): boolean {
  const max = Number(studio.membership.entitlements?.["staff.max"] ?? 0);
  return max > 3;
}
