import { PhoneSignIn, type AuthClient } from "@promarket/api-client/auth";
import { useMemo, type ReactNode } from "react";
import { PhoneSignInScreen } from "./PhoneSignInScreen";

export interface PhoneLoginPageProps {
  client: AuthClient;
  apiUrl: string;
  /** Another way in, when this environment has Cognito too. */
  other?: ReactNode;
}

/**
 * The customer's sign-in by phone (M-6): the tokens go to `authClient.adoptPhone`; the login page then sees the
 * session and goes to `returnTo`, where `POST /api/v1/session` runs as after any sign-in.
 */
export function PhoneLoginPage({ client, apiUrl, other }: PhoneLoginPageProps) {
  const api = useMemo(() => new PhoneSignIn({ apiUrl }), [apiUrl]);
  return (
    <PhoneSignInScreen
      api={api}
      title="התחברות ל־ProMarket"
      subtitle="ההתחברות וההרשמה זהות: כתבו את מספר הנייד ונשלח אליכם קוד ב־WhatsApp. אחרי זה אפשר לפנות לבעלי מקצוע, לראות את תשובותיהם ולכתוב ביקורות."
      onSignedIn={(tokens) => client.adoptPhone(tokens)}
      other={other}
    />
  );
}
