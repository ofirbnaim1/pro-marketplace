/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** `true`: the lawyer-approved terms and privacy pages are public; `draft`: shown with a draft banner; unset: hidden (task LEGAL-1). */
  readonly VITE_LEGAL_PUBLISHED?: string;
  readonly VITE_API_URL?: string;
  readonly VITE_COGNITO_DOMAIN?: string;
  readonly VITE_COGNITO_CLIENT_ID?: string;
  readonly VITE_PHONE_SIGN_IN?: string;
  readonly VITE_BRANDED_LOGIN?: string;
  /** The professionals' app (apps/admin-web), for the download page's link to its own `/app`; optional. */
  readonly VITE_BUSINESS_URL?: string;
  /** The customers' Google Play listing, once it exists (docs/61 section 4); optional. */
  readonly VITE_PLAY_STORE_URL?: string;
  /** The professionals' console origin (admin-web), where `/pros` sends a professional to sign up (MKT-1). */
  readonly VITE_CONSOLE_URL?: string;
  /** The IndexNow key the Pages worker serves at /<key>.txt (MKT-1); read by vite.config.ts only. */
  readonly VITE_INDEXNOW_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
