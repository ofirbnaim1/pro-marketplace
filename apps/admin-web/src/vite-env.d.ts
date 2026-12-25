/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_COGNITO_DOMAIN?: string;
  readonly VITE_COGNITO_CLIENT_ID?: string;
  readonly VITE_PHONE_SIGN_IN?: string;
  readonly VITE_COGNITO_MFA_SETUP?: string;
  /** The customer app, for "view the public page" links (/p/<slug>); optional. */
  readonly VITE_CLIENT_URL?: string;
  /** The professionals' Google Play listing, once it exists (docs/61 section 4); optional. */
  readonly VITE_PLAY_STORE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
