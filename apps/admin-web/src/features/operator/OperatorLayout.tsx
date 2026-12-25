import { useState } from "react";
import { NavLink, Outlet } from "react-router";
import { useAuth } from "../../auth/AuthProvider";
import { Button } from "../../shared/design-system";
import { OperatorMfaGate, StepUpDialog, useMfaStatus } from "./OperatorMfa";

/**
 * The operator's marketplace screens (docs/51 section 3.3, docs/55 sections 5 and 6, task M-8): the verification
 * queue and the review reports. They call `/api/v1/platform/*`, which answers only an operator-pool sign-in from a
 * registered operator (docs/26 section 9); anyone else sees the API's refusal. One column on a phone, the same
 * functions on a computer (D15), sign-out included. Behind the second factor (SEC-3): until an authenticator app is set
 * up and this sign-in passed it, only that step is shown; a change or an export asks for a fresh code (the "אימות מחדש" button).
 */
export function OperatorLayout() {
  const { client } = useAuth();
  const status = useMfaStatus();
  const [stepUp, setStepUp] = useState(false);
  const unlocked = !status.data?.required || (status.data.enrolled && status.data.verified);
  return (
    <main className="tp-page tp-stack" style={{ maxWidth: 1040, marginInline: "auto", width: "100%" }}>
      <header className="tp-stack" style={{ gap: 8 }}>
        <div className="tp-row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <span className="tp-eyebrow">צוות ProMarket</span>
          <div className="tp-row" style={{ gap: 4 }}>
            {unlocked && status.data?.required && (
              <Button variant="ghost" size="sm" icon="shield" onClick={() => setStepUp(true)}>
                אימות מחדש
              </Button>
            )}
            <Button variant="ghost" size="sm" icon="log-out" onClick={() => client?.signOut()}>
              התנתקות
            </Button>
          </div>
        </div>
        {unlocked && (
          <nav aria-label="תפעול" className="tp-row" style={{ gap: 16, flexWrap: "wrap" }}>
            <NavLink to="/operator/verifications">אימות עסקים</NavLink>
            <NavLink to="/operator/reviews">דיווחים על ביקורות</NavLink>
            <NavLink to="/operator/subscriptions">מנויים</NavLink>
            <NavLink to="/operator/access-log">יומן גישה</NavLink>
            <NavLink to="/operator/security">אבטחה</NavLink>
          </nav>
        )}
      </header>
      <OperatorMfaGate>
        <Outlet />
      </OperatorMfaGate>
      <StepUpDialog open={stepUp} onClose={() => setStepUp(false)} />
    </main>
  );
}
