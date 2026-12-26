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
 * The professional's sign-in by phone (M-6): the same code by WhatsApp as the customers'. A new number makes an
 * account, which can then open a business (a verified phone is enough). The tokens go to `authClient.adoptPhone`.
 */
export function PhoneLoginPage({ client, apiUrl, other }: PhoneLoginPageProps) {
  const api = useMemo(() => new PhoneSignIn({ apiUrl }), [apiUrl]);
  return (
    <PhoneSignInScreen
      api={api}
      title={
        <>
          ניהול העסק ב־<bdi>ProMarket</bdi>
        </>
      }
      subtitle="כתבו את מספר הנייד שלכם ונשלח אליו קוד אימות ב־WhatsApp. בהתחברות הראשונה ייפתח חשבון, ואחריו אפשר יהיה לפתוח את דף העסק."
      onSignedIn={(tokens) => client.adoptPhone(tokens)}
      other={other}
    />
  );
}
