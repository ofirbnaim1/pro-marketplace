import { useState } from "react";
import { useNavigate } from "react-router";
import { Banner, Button } from "../shared/design-system";
import { useAuth } from "./AuthProvider";
import { brandedLoginEnabled, phoneSignInEnabled } from "./config";

/**
 * Sign-in and sign-up, through the Cognito Hosted UI, or through our own screen on `/login` when `branded_login` is
 * on; back to `returnTo` afterwards.
 */
export function SignInButtons({
  returnTo,
  beforeLeave,
  email = false,
}: {
  returnTo: string;
  beforeLeave?: () => void;
  /** The "email and password" choice on the sign-in page: the Hosted UI even when phone sign-in is on. */
  email?: boolean;
}) {
  const { client } = useAuth();
  const navigate = useNavigate();
  const [leaving, setLeaving] = useState<"login" | "signup" | null>(null);

  if (!client) {
    return (
      <Banner tone="warning" icon="info">
        ההתחברות לא מוגדרת בסביבה הזו (VITE_COGNITO_DOMAIN, VITE_COGNITO_CLIENT_ID).
      </Banner>
    );
  }

  if (phoneSignInEnabled() && !email) {
    // One door for both: the first right code makes the account (M-6).
    const query = new URLSearchParams({ returnTo });
    return (
      <Button
        block
        onClick={() => {
          beforeLeave?.();
          void navigate(`/login?${query.toString()}`);
        }}
      >
        התחברות או הרשמה עם הטלפון
      </Button>
    );
  }

  const go = (screen: "login" | "signup") => {
    beforeLeave?.();
    if (brandedLoginEnabled()) {
      const query = new URLSearchParams({ returnTo, ...(screen === "signup" ? { screen } : {}) });
      return void navigate(`/login?${query.toString()}`);
    }
    setLeaving(screen);
    void client.signIn(returnTo, screen);
  };

  return (
    <>
      <Button block loading={leaving === "login"} onClick={() => go("login")}>
        התחברות
      </Button>
      <Button block variant="secondary" loading={leaving === "signup"} onClick={() => go("signup")}>
        הרשמה
      </Button>
    </>
  );
}
