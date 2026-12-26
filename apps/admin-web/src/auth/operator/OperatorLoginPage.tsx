import { useState } from "react";
import { Navigate, useSearchParams } from "react-router";
import { Banner, Button, ButtonLink } from "../../shared/design-system";
import { useAuth } from "../AuthProvider";
import { safeOperatorReturnTo } from "./OperatorSignIn";

/**
 * `/operator/login` (task OPS-1): the ProMarket team signs in here with the operator pool (no self sign-up, TOTP where
 * the environment requires it, 15-minute tokens and a 12-hour session), not with the console's account.
 */
export function OperatorLoginPage() {
  const { client, isSignedIn } = useAuth();
  const [params] = useSearchParams();
  const returnTo = safeOperatorReturnTo(params.get("returnTo"));
  const [leaving, setLeaving] = useState(false);

  if (isSignedIn) return <Navigate to={returnTo} replace />;

  return (
    <main className="tp-page tp-page--center">
      <div className="tp-card tp-stack">
        <span className="tp-rail__logo" aria-hidden="true">
          P
        </span>
        <h1>
          התחברות צוות <bdi>ProMarket</bdi>
        </h1>
        {params.get("expired") === "1" && (
          <Banner tone="warning" icon="info">
            ההתחברות הסתיימה. התחברו שוב כדי להמשיך.
          </Banner>
        )}
        {client ? (
          <>
            <p className="tp-muted">אימות עסקים, דיווחים על ביקורות ומנויים. לחשבונות צוות רשומים בלבד.</p>
            <Button
              block
              loading={leaving}
              onClick={() => {
                setLeaving(true);
                void client.signIn(returnTo);
              }}
            >
              התחברות לצוות
            </Button>
          </>
        ) : (
          <Banner tone="danger" icon="info">
            התחברות הצוות לא הוגדרה בסביבה הזו.
          </Banner>
        )}
        <ButtonLink to="/login" variant="ghost" block>
          לניהול העסק
        </ButtonLink>
      </div>
    </main>
  );
}
