/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** `true`: the lawyer-approved terms and privacy pages are public; `draft`: shown with a draft banner; unset: hidden (task LEGAL-1). */
  readonly VITE_LEGAL_PUBLISHED?: string;
  readonly VITE_API_URL?: string;
  readonly VITE_COGNITO_DOMAIN?: string;
  readonly VITE_COGNITO_CLIENT_ID?: string;
  readonly VITE_PHONE_SIGN_IN?: string;
  /** Cloudflare Turnstile site key (public); see docs/runbooks/abuse-protection.md. */
  readonly VITE_TURNSTILE_SITE_KEY?: string;
  readonly VITE_COGNITO_MFA_SETUP?: string;
  /** The customer app, for "view the public page" links (/p/<slug>); optional. */
  readonly VITE_CLIENT_URL?: string;
  /** The operator pool's Cognito domain, for the team's sign-in at /operator/login (task OPS-1). */
  readonly VITE_OPERATOR_COGNITO_DOMAIN?: string;
  /** The operator pool's app client (`promarket-<env>-operators-platform-admin-web`). */
  readonly VITE_OPERATOR_COGNITO_CLIENT_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
