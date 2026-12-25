import { Outlet } from "react-router";
import { useAuth } from "../../auth/AuthProvider";
import { Button, NavTabs, type NavTab } from "../../shared/design-system";

const operatorTabs: NavTab[] = [
  { to: "/operator/verifications", label: "אימות עסקים" },
  { to: "/operator/reviews", label: "דיווחים על ביקורות" },
  { to: "/operator/subscriptions", label: "מנויים" },
];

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
        <NavTabs label="תפעול" tabs={operatorTabs} />
      </header>
      <Outlet />
    </main>
  );
}
