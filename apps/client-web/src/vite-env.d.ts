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
  readonly VITE_BRANDED_LOGIN?: string;
  /** The professionals' console origin (admin-web), where `/pros` sends a professional to sign up (MKT-1). */
  readonly VITE_CONSOLE_URL?: string;
  /** The IndexNow key the Pages worker serves at /<key>.txt (MKT-1); read by vite.config.ts only. */
  readonly VITE_INDEXNOW_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
