import { Outlet } from "react-router";
import { useAuth } from "../../auth/AuthProvider";
import { Button, NavTabs, type NavTab } from "../../shared/design-system";
import styles from "./operator.module.css";
import { useOperatorCounts } from "./operator";

/**
 * The operator's back office (docs/51 section 3.3, docs/55 sections 5 and 6): a landing page with what waits for the
 * team, and the three queues, each tab with its count. They call `/api/v1/platform/*`, which answers only an
 * operator-pool sign-in from a registered operator (docs/26 section 9); anyone else sees the API's refusal. One column
 * on a phone, the same functions on a computer (D15), sign-out included.
 */
export function OperatorLayout() {
  const { client } = useAuth();
  const counts = useOperatorCounts();
  const tabs: NavTab[] = [
    { to: "/operator", label: "סקירה" },
    {
      to: "/operator/verifications",
      label: "אימות עסקים",
      count: counts.verifications.count,
      countLabel: `${counts.verifications.count} עסקים מחכים לאימות`,
    },
    {
      to: "/operator/reviews",
      label: "דיווחים על ביקורות",
      count: counts.reports.count,
      countLabel: `${counts.reports.count} ביקורות עם דיווח פתוח`,
    },
    { to: "/operator/complaints", label: "תלונות" },
    {
      to: "/operator/subscriptions",
      label: "מנויים",
      count: counts.subscriptions.count,
      countLabel: `${counts.subscriptions.count} מנויים שדורשים טיפול`,
    },
  ];
  return (
    <main className={`tp-page ${styles.frame}`}>
      <header className={styles.bar}>
        <span className={styles.brand}>
          <span className="tp-rail__logo tp-rail__logo--sm" aria-hidden="true">
            P
          </span>
          <span>
            צוות <bdi>ProMarket</bdi>
          </span>
        </span>
        <Button variant="ghost" size="sm" icon="log-out" onClick={() => client?.signOut()}>
          התנתקות
        </Button>
      </header>
      <NavTabs label="תפעול" tabs={tabs} />
      <Outlet />
    </main>
  );
}
