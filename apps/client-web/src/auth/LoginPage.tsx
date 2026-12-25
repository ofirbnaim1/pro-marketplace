import { BackRow } from "../shared/BackRow";
import { cognitoRegion, safeReturnTo } from "@promarket/api-client/auth";
import { useState } from "react";
import { Navigate, useSearchParams } from "react-router";
import { useMe } from "../account/account";
import { needsName } from "../shared/NameField";
import { useStudioPath } from "../app/studioPath";
import { useStudioBrand } from "../app/studioLook";
import { useAuth } from "./AuthProvider";
import { BrandedLoginPage } from "./BrandedLoginPage";
import { brandedLoginEnabled, phoneSignInEnabled, readAppConfig } from "./config";
import { FirstNameStep } from "./phone/FirstNameStep";
import { PhoneLoginPage } from "./phone/PhoneLoginPage";
import { SignInButtons } from "./SignInButtons";

/**
 * With `branded_login` on, our own sign-in screen (docs/36); otherwise sign-in and sign-up both go to the Cognito
 * Hosted UI and this page only explains and sends the visitor there. In a studio's own app the screen wears that
 * studio's name, logo and accent (WL5); ProMarket's when its brand cannot be read.
 */
export function LoginPage() {
  const { client, isSignedIn } = useAuth();
  const [params] = useSearchParams();
  const returnTo = safeReturnTo(params.get("returnTo") ?? "/");
  const studioBrand = useStudioBrand(useStudioPath());
  // Set while this page shows the sign-in, so only a sign-in made here is asked for a name afterwards.
  const [signingIn] = useState(() => !isSignedIn);

  if (isSignedIn) {
    return signingIn && client?.isPhoneSession ? (
      <AfterPhoneSignIn returnTo={returnTo} />
    ) : (
      <Navigate to={returnTo} replace />
    );
  }

  // Phone sign-in first (M-6, decision D-2); email and password stay one tap away where Cognito is configured.
  if (phoneSignInEnabled() && client && params.get("method") !== "email") {
    const emailLink = client.config.cognitoDomain ? (
      <a href={`?${new URLSearchParams({ returnTo, method: "email" }).toString()}`}>כניסה עם אימייל וסיסמה</a>
    ) : null;
    return <PhoneLoginPage client={client} apiUrl={readAppConfig().apiUrl} other={emailLink} />;
  }

  if (brandedLoginEnabled() && client && cognitoRegion(client.config.cognitoDomain)) {
    // Not ProMarket's look first and the studio's a moment later: wait for the brand, which is cached after the first read.
    if (studioBrand.isLoading) return null;
    const brand = studioBrand.data;
    return (
      <BrandedLoginPage
        client={client}
        returnTo={returnTo}
        initialView={params.get("screen") === "signup" ? "signup" : "email"}
        brand={brand ? { name: brand.appName, logoUrl: brand.logoUrl, accent: brand.accentId } : undefined}
      />
    );
  }

  return (
    <main className="tp-page tp-page--center">
      <BackRow fallback="/" />
      <div className="tp-card tp-stack">
        <span className="tp-rail__logo" aria-hidden="true">
          P
        </span>
        <h1>ברוכים הבאים ל־ProMarket</h1>
        <p className="tp-muted">התחברו כדי לראות את הפניות והתשובות מבעלי המקצוע.</p>
        <SignInButtons returnTo={returnTo} email={params.get("method") === "email"} />
      </div>
    </main>
  );
}

/** After a phone sign-in: the first name when the account has none (a new sign-up), then on to `returnTo`. */
function AfterPhoneSignIn({ returnTo }: { returnTo: string }) {
  const me = useMe();
  const [done, setDone] = useState(false);
  if (me.isPending) return null;
  if (!done && me.data && needsName(me.data.displayName)) return <FirstNameStep onDone={() => setDone(true)} />;
  return <Navigate to={returnTo} replace />;
}
