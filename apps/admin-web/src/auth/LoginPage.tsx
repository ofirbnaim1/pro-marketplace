import { safeReturnTo } from "@promarket/api-client/auth";
import { Navigate, useSearchParams } from "react-router";
import { useAuth } from "./AuthProvider";
import { phoneSignInEnabled, readAppConfig } from "./config";
import { PhoneLoginPage } from "./phone/PhoneLoginPage";
import { SignInButtons } from "./SignInButtons";

/**
 * With phone sign-in on (M-6), the phone and code screens; otherwise sign-in and sign-up both go to the Cognito Hosted
 * UI and this page only explains and sends the visitor there.
 */
export function LoginPage() {
  const { client, isSignedIn } = useAuth();
  const [params] = useSearchParams();
  const returnTo = safeReturnTo(params.get("returnTo") ?? "/");

  if (isSignedIn) return <Navigate to={returnTo} replace />;

  // Phone sign-in first (M-6, decision D-2); the Hosted UI stays one tap away where Cognito is configured.
  if (phoneSignInEnabled() && client && params.get("method") !== "email") {
    const emailLink = client.config.cognitoDomain ? (
      <a href={`?${new URLSearchParams({ returnTo, method: "email" }).toString()}`}>התחברות עם אימייל וסיסמה</a>
    ) : null;
    return <PhoneLoginPage client={client} apiUrl={readAppConfig().apiUrl} other={emailLink} />;
  }

  return (
    <main className="tp-page tp-page--center">
      <div className="tp-card tp-stack">
        <span className="tp-rail__logo" aria-hidden="true">
          P
        </span>
        <h1>
          ניהול העסק ב־<bdi>ProMarket</bdi>
        </h1>
        <p className="tp-muted">התחברו כדי לנהל את העסק: הפניות, דף העסק והביקורות.</p>
        <SignInButtons returnTo={returnTo} email={params.get("method") === "email"} />
      </div>
    </main>
  );
}
