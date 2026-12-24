import { NavLink, Outlet } from "react-router";

/**
 * The operator's marketplace screens (docs/51 section 3.3, docs/55 sections 5 and 6, task M-8): the verification
 * queue and the review reports. They call `/api/v1/platform/*`, which answers only an operator-pool sign-in from a
 * registered operator (docs/26 section 9); anyone else sees the API's refusal. One column on a phone, the same
 * functions on a computer (D15).
 */
export function OperatorLayout() {
  return (
    <main className="tp-page tp-stack" style={{ maxWidth: 1040, marginInline: "auto", width: "100%" }}>
      <header className="tp-stack" style={{ gap: 8 }}>
        <span className="tp-eyebrow">צוות ProMarket</span>
        <nav aria-label="תפעול" className="tp-row" style={{ gap: 16 }}>
          <NavLink to="/operator/verifications">אימות עסקים</NavLink>
          <NavLink to="/operator/reviews">דיווחים על ביקורות</NavLink>
          <NavLink to="/operator/subscriptions">מנויים</NavLink>
        </nav>
      </header>
      <Outlet />
    </main>
  );
}
