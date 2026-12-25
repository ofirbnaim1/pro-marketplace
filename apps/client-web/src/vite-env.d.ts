/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_COGNITO_DOMAIN?: string;
  readonly VITE_COGNITO_CLIENT_ID?: string;
  readonly VITE_PHONE_SIGN_IN?: string;
  readonly VITE_BRANDED_LOGIN?: string;
  /** The professionals' app (apps/admin-web), for the download page's link to its own `/app`; optional. */
  readonly VITE_BUSINESS_URL?: string;
  /** The customers' Google Play listing, once it exists (docs/61 section 4); optional. */
  readonly VITE_PLAY_STORE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
