import { useState } from "react";
import { Outlet } from "react-router";
import { useAuth } from "../../auth/AuthProvider";
import { Button, NavTabs, type NavTab } from "../../shared/design-system";
import styles from "./operator.module.css";
import { OperatorMfaGate, StepUpDialog, useMfaStatus } from "./OperatorMfa";
import { useOperatorCounts } from "./operator";

/**
 * The operator's back office (docs/51 section 3.3, docs/55 sections 5 and 6): a landing page with what waits for the
 * team, and the queues, each tab with its count. They call `/api/v1/platform/*`, which answers only an
 * operator-pool sign-in from a registered operator (docs/26 section 9); anyone else sees the API's refusal. One column
 * on a phone, the same functions on a computer (D15), sign-out included. Behind the second factor (SEC-3): until an
 * authenticator app is set up and this sign-in passed it, only that step is shown; a change or an export asks for a
 * fresh code (the "אימות מחדש" button).
 */
export function OperatorLayout() {
  const { client } = useAuth();
  const counts = useOperatorCounts();
  const status = useMfaStatus();
  const [stepUp, setStepUp] = useState(false);
  const unlocked = !status.data?.required || (status.data.enrolled && status.data.verified);
  const tabs: NavTab[] = [
    { to: "/operator", label: "סקירה" },
    {
      to: "/operator/verifications",
      label: "אימות עסקים",
      count: counts.verifications.count,
      countLabel:
        counts.verifications.count === 1 ? "עסק אחד מחכה לאימות" : `${counts.verifications.count} עסקים מחכים לאימות`,
    },
    {
      to: "/operator/reviews",
      label: "דיווחים על ביקורות",
      count: counts.reports.count,
      countLabel:
        counts.reports.count === 1 ? "ביקורת אחת עם דיווח פתוח" : `${counts.reports.count} ביקורות עם דיווח פתוח`,
    },
    { to: "/operator/complaints", label: "דיווחים על עבודות" },
    {
      to: "/operator/subscriptions",
      label: "מנויים",
      count: counts.subscriptions.count,
      countLabel:
        counts.subscriptions.count === 1
          ? "מנוי אחד שדורש טיפול"
          : `${counts.subscriptions.count} מנויים שדורשים טיפול`,
    },
    { to: "/operator/access-log", label: "יומן גישה" },
    { to: "/operator/security", label: "אבטחה" },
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
        <span className={styles.barEnd}>
          {unlocked && status.data?.required && (
            <Button variant="ghost" size="sm" icon="shield" onClick={() => setStepUp(true)}>
              אימות מחדש
            </Button>
          )}
          <Button variant="ghost" size="sm" icon="log-out" onClick={() => client?.signOut()}>
            התנתקות
          </Button>
        </span>
      </header>
      {unlocked && <NavTabs label="תפעול" tabs={tabs} />}
      <OperatorMfaGate>
        <Outlet />
      </OperatorMfaGate>
      <StepUpDialog open={stepUp} onClose={() => setStepUp(false)} />
    </main>
  );
}
