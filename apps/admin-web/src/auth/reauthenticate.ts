import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router";
import { useAuth } from "./AuthProvider";

/**
 * Signs the person in again for a step-up (`auth.step_up_required`: a sign-in within ten minutes, docs/27 section
 * 3.6) and comes back to this screen. A Cognito session goes through the Hosted UI's password step; a phone session
 * (docs/56 section 3) has no Hosted UI, so it is dropped here and the phone sign-in screen asks for a new code.
 */
export function useReauthenticate(): () => void {
  const { client } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  return useCallback(() => {
    if (!client) return;
    if (client.isPhoneSession) {
      client.forget();
      void navigate(`/login?${new URLSearchParams({ returnTo: pathname }).toString()}`);
      return;
    }
    void client.signIn(pathname, "reauthenticate");
  }, [client, navigate, pathname]);
}
