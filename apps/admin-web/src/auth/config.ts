import { accountAdminScope, type AuthConfig } from "@promarket/api-client/auth";

/**
 * Where the app signs in and which API it calls. Values come from Vite env variables (`.env.example`); none of
 * them is a secret: a browser app client has no client secret, and the bundle ships these values anyway.
 */
export interface AppConfig {
  /** API origin; `""` means the same origin (behind CloudFront). */
  apiUrl: string;
  /**
   * Null when neither Cognito nor phone sign-in is configured: the app then shows a setup message instead of a
   * sign-in button. With phone sign-in only (local development), `cognitoDomain` and `clientId` are empty.
   */
  auth: AuthConfig | null;
}

/**
 * Phone sign-in (M-6, docs/56 section 3): a code by WhatsApp, checked by our API. `VITE_PHONE_SIGN_IN=true` makes it
 * the sign-in screen; off by default until the owner approves the WhatsApp cost for an environment.
 */
export function phoneSignInEnabled(env: ImportMetaEnv = import.meta.env): boolean {
  return env.VITE_PHONE_SIGN_IN === "true";
}

export function readAppConfig(env: ImportMetaEnv = import.meta.env, origin = window.location.origin): AppConfig {
  const cognitoDomain = (env.VITE_COGNITO_DOMAIN ?? "").replace(/\/+$/, "");
  const clientId = env.VITE_COGNITO_CLIENT_ID ?? "";
  // Two-step sign-in setup calls Cognito with the user's token, which needs this scope; the app client must allow it.
  // It is optional: only the sign-in that /account/security starts asks for it, never a normal one.
  const mfaSetup = env.VITE_COGNITO_MFA_SETUP === "true";
  return {
    apiUrl: (env.VITE_API_URL ?? "").replace(/\/+$/, ""),
    auth:
      cognitoDomain && clientId
        ? {
            cognitoDomain,
            clientId,
            redirectUri: `${origin}/auth/callback`,
            logoutUri: `${origin}/`,
            ...(mfaSetup ? { optionalScopes: [accountAdminScope] } : {}),
          }
        : phoneSignInEnabled(env)
          ? { cognitoDomain: "", clientId: "", redirectUri: `${origin}/auth/callback`, logoutUri: `${origin}/` }
          : null,
  };
}

/**
 * The ProMarket team's sign-in (task OPS-1): the operator pool (ADR-0023), never the customer pool, so the console's
 * session and the operator's are two separate sessions. Null when the environment has no operator pool configured;
 * `/operator/login` then says so. The callback and the sign-out page live under `/operator`, and both must be among
 * the operator client's exact URLs (`infrastructure/config/<env>.ts`, `cognitoCallbackUrls.platformAdminWeb`).
 */
export function readOperatorAuthConfig(
  env: ImportMetaEnv = import.meta.env,
  origin = window.location.origin,
): AuthConfig | null {
  const cognitoDomain = (env.VITE_OPERATOR_COGNITO_DOMAIN ?? "").replace(/\/+$/, "");
  const clientId = env.VITE_OPERATOR_COGNITO_CLIENT_ID ?? "";
  if (!cognitoDomain || !clientId) return null;
  return {
    cognitoDomain,
    clientId,
    redirectUri: `${origin}/operator/auth/callback`,
    logoutUri: `${origin}/operator/login`,
  };
}

/** The storage name of the operator's session (`promarket.admin-web-operator.session`), apart from the console's. */
export const operatorAuthApp = "admin-web-operator";
