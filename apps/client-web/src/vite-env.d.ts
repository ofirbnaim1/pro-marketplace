/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_COGNITO_DOMAIN?: string;
  readonly VITE_COGNITO_CLIENT_ID?: string;
  readonly VITE_PHONE_SIGN_IN?: string;
  /** Cloudflare Turnstile site key (public); see docs/runbooks/abuse-protection.md. */
  readonly VITE_TURNSTILE_SITE_KEY?: string;
  readonly VITE_BRANDED_LOGIN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
