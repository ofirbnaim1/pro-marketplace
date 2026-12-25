import { Suspense, useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { NavLink, Outlet, useParams } from "react-router";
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
  IconButtonLink,
  cx,
  type IconName,
} from "../../shared/design-system";
import { useMediaQuery, WIDE_SCREEN } from "../../shared/useMediaQuery";
import { inquiriesPermission, useBusinessInquiries } from "../inquiries/inquiries";
import { useNotices } from "../notices/notices";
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
  /** Shows an unread count beside the link: the inbox's conversations (task M-5) or the business's notices (docs/60). */
  counted?: "inquiries" | "notices";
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
    counted: "inquiries",
  },
  // What the platform tells the business by itself: monthly report, reminders, referral credits (docs/60).
  { to: "notices", label: "עדכונים", icon: "bell", permission: "members.view", counted: "notices" },
  // The business page (task M-2 console): the owner's.
  { to: "business", label: "דף העסק", icon: "edit", permission: "marketplace.page.edit", quick: "דף העסק" },
  // The monthly report (GROW-1): the owner's, with the page.
  { to: "report", label: "דוח חודשי", icon: "bar-chart", permission: "marketplace.page.edit" },
  { to: "", label: "הצוות", icon: "users", permission: "members.view" },
  { to: "people", label: "אנשים", icon: "user", permission: "people.view", quick: "אנשים" },
  // Reviews and verification (docs/55, task M-8): the owner's.
  { to: "reviews", label: "ביקורות", icon: "star", permission: "marketplace.reviews.reply", quick: "ביקורות" },
  { to: "verification", label: "אימות העסק", icon: "shield", permission: "marketplace.page.edit" },
  // The page's link, QR code and badge for the professional's own marketing (task OPS-2): the owner's.
  { to: "share", label: "שיתוף הדף", icon: "qr", permission: "marketplace.page.edit" },
  // Merging duplicate people opens from the people list (a studio tool a service business rarely needs on its own).
  { to: "invitations", label: "הזמנות", icon: "mail", permission: "members.invite.staff", quick: "הזמנות" },
  // Owners and admins, on every plan: no plan limits the team (decision P-9, 2026-12-25).
  { to: "roles", label: "תפקידים", icon: "shield", permission: "members.manage" },
  { to: "audit", label: "יומן פעולות", icon: "list", permission: "audit.view" },
  { to: "billing", label: "המנוי שלי", icon: "credit-card", permission: "billing.view" },
  // Inviting professionals: a free month for both when the invited business pays (GROW-2).
  { to: "referrals", label: "הזמנת בעלי מקצוע", icon: "user", permission: "billing.view" },
  { to: "settings", label: "הגדרות", icon: "settings", permission: "organization.settings.manage", quick: "הגדרות" },
];

/** The bottom bar's order: what the professional opens most from a phone; the first four the member may open. */
const quickOrder = ["today", "inquiries", "business", "reviews", "people", "invitations", "settings"];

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

  const visible = sections.filter((section) =>
    typeof section.permission === "string"
      ? studio.can(section.permission)
      : section.permission.some((permission) => studio.can(permission)),
  );
  const unread =
    useBusinessInquiries(studio.organizationId, studio.can(inquiriesPermission)).data?.unreadConversations ?? 0;
  const unreadNotices = useNotices(studio.organizationId).data?.unreadCount ?? 0;
  const count = (section: Section) =>
    section.counted === "inquiries" && unread > 0 ? (
      <CountBadge count={unread} label={unread === 1 ? "פנייה אחת עם הודעה חדשה" : `${unread} פניות עם הודעות חדשות`} />
    ) : section.counted === "notices" && unreadNotices > 0 ? (
      <CountBadge
        count={unreadNotices}
        label={unreadNotices === 1 ? "עדכון אחד שלא נקרא" : `${unreadNotices} עדכונים שלא נקראו`}
      />
    ) : null;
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
          <IconButtonLink
            to="notices"
            icon="bell"
            label={unreadNotices > 0 ? `עדכונים, ${unreadNotices} שלא נקראו` : "עדכונים"}
            count={unreadNotices}
          />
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
            <NavLink key={section.to} to={section.to} end className="tp-nav__item" onClick={() => setMenuOpen(false)}>
              <Icon name={section.icon} />
              {section.label}
              {count(section)}
            </NavLink>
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
          <ButtonLink to="ideas" variant="ghost" size="sm" icon="lightbulb" onClick={() => setMenuOpen(false)}>
            רעיונות לשיפור
          </ButtonLink>
          <ButtonLink to={securityPath} variant="ghost" size="sm" icon="shield">
            אבטחת החשבון
          </ButtonLink>
          <Button variant="ghost" size="sm" icon="log-out" onClick={() => client?.signOut()}>
            התנתקות
          </Button>
        </div>
      </aside>

      {/* The page's main landmark, so a screen reader and the skip link jump past the menu (WCAG 1.3.1, 2.4.1). */}
      <main className={styles.content} inert={open}>
        <ConsoleNotices />
        <IncomingTransferBanner />
        <CommandPaletteProvider value={openPalette}>
          <Suspense fallback={<ScreenSkeleton inConsole />}>
            <Outlet />
          </Suspense>
        </CommandPaletteProvider>
      </main>

      {palette.open && <CommandPalette sections={visible} onClose={() => palette.setOpen(false)} />}

      {!wide && (
        <nav className={cx("tp-tabbar tp-tabbar--fixed", styles.tabbar)} aria-label="קיצורי דרך" inert={open}>
          {quick.map((section) => (
            <NavLink key={section.to} to={section.to} end className="tp-tabbar__item">
              <Icon name={section.icon} />
              <span>{section.quick}</span>
              {count(section)}
            </NavLink>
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

function StudioLogo({ studio }: { studio: Studio }) {
  return (
    <span className="tp-rail__logo tp-rail__logo--sm" aria-hidden="true">
      {studio.displayName.charAt(0)}
    </span>
  );
}
