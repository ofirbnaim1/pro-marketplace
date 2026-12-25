import { NavLink, Outlet } from "react-router";
import { useAuth } from "../../auth/AuthProvider";
import { Button } from "../../shared/design-system";

/** A finger-sized tab (44px tall, WCAG 2.5.8 and the design system's floor). */
const navLink = { display: "inline-flex", alignItems: "center", minHeight: 44 } as const;

/**
 * The operator's marketplace screens (docs/51 section 3.3, docs/55 sections 5 and 6, task M-8): the verification
 * queue and the review reports. They call `/api/v1/platform/*`, which answers only an operator-pool sign-in from a
 * registered operator (docs/26 section 9); anyone else sees the API's refusal. One column on a phone, the same
 * functions on a computer (D15), sign-out included.
 */
export function OperatorLayout() {
  const { client } = useAuth();
  return (
    <main className="tp-page tp-stack" style={{ maxWidth: 1040, marginInline: "auto", width: "100%" }}>
      <header className="tp-stack" style={{ gap: 8 }}>
        <div className="tp-row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <span className="tp-eyebrow">צוות ProMarket</span>
          <Button variant="ghost" size="sm" icon="log-out" onClick={() => client?.signOut()}>
            התנתקות
          </Button>
        </div>
        <nav aria-label="תפעול" className="tp-row" style={{ gap: 16 }}>
          <NavLink to="/operator/queue" style={navLink}>
            ממתין לטיפול
          </NavLink>
          <NavLink to="/operator/verifications" style={navLink}>
            אימות עסקים
          </NavLink>
          <NavLink to="/operator/reviews" style={navLink}>
            דיווחים על ביקורות
          </NavLink>
          <NavLink to="/operator/subscriptions" style={navLink}>
            מנויים
          </NavLink>
          <NavLink to="/operator/ideas" style={navLink}>
            רעיונות
          </NavLink>
        </nav>
      </header>
      <Outlet />
    </main>
  );
}
