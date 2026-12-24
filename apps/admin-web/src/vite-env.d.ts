/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_COGNITO_DOMAIN?: string;
  readonly VITE_COGNITO_CLIENT_ID?: string;
  readonly VITE_PHONE_SIGN_IN?: string;
  readonly VITE_COGNITO_MFA_SETUP?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
