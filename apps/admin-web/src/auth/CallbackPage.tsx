import { SignInError } from "@promarket/api-client/auth";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { Banner, ButtonLink, Skeleton } from "../shared/design-system";
import { useAuth } from "./AuthProvider";

/**
 * `/auth/callback`: the Hosted UI returns here with `?code&state`. The operator's sign-in (task OPS-1) returns to
 * `/operator/auth/callback` and goes back to `/operator/login` when it fails.
 */
export function CallbackPage({ loginPath = "/login" }: { loginPath?: string }) {
  const { client } = useAuth();
  const { search } = useLocation();
  const navigate = useNavigate();
  const [failed, setFailed] = useState<"denied" | "other" | null>(client ? null : "other");

  useEffect(() => {
    if (!client) return;
    let current = true;
    client.completeSignIn(search).then(
      (returnTo) => {
        // replace: the code is single-use, so Back must not return to this URL.
        if (current) void navigate(returnTo, { replace: true });
      },
      (error: unknown) => {
        if (current) setFailed(error instanceof SignInError && error.code === "denied" ? "denied" : "other");
      },
    );
    return () => {
      current = false;
    };
  }, [client, search, navigate]);

  if (!failed) {
    return (
      <main className="tp-page tp-page--center" aria-busy="true">
        <span className="tp-sr-only">מתחברים…</span>
        <Skeleton height={120} />
      </main>
    );
  }

  return (
    <main className="tp-page tp-page--center tp-stack">
      <Banner tone="danger" icon="info">
        {failed === "denied" ? "ההתחברות בוטלה." : "ההתחברות נכשלה. נסו שוב."}
      </Banner>
      <ButtonLink to={loginPath} replace variant="secondary">
        חזרה להתחברות
      </ButtonLink>
    </main>
  );
}
