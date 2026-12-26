// Cognito sign-in for the browser apps (authorization code + PKCE). Imported as `@promarket/api-client/auth`.
export { AuthClient, defaultScopes, safeReturnTo, SignInError } from "./authClient";
export type { AuthClientOptions, AuthConfig, Session } from "./authClient";
export {
  accessTokenAuthTime,
  accessTokenScopes,
  accountAdminScope,
  CognitoAccount,
  CognitoAccountError,
  cognitoRegion,
  otpauthUri,
} from "./cognitoAccount";
export type { CognitoAccountErrorCode, CognitoAccountOptions, TotpStatus } from "./cognitoAccount";
export { CognitoSignIn, CognitoSignInError } from "./cognitoSignIn";
export type {
  CognitoSignInErrorCode,
  CognitoSignInOptions,
  CognitoTokens,
  SignInFactor,
  SignInStep,
} from "./cognitoSignIn";
export { codeChallenge, randomUrlSafe } from "./pkce";
export {
  codeDigits,
  formatIsraeliMobileInput,
  israeliMobileE164,
  PhoneSignIn,
  PhoneSignInError,
  phoneSignInError,
  readAnswer,
} from "./phoneSignIn";
export type { PhoneChallenge, PhoneSignInErrorCode, PhoneSignInOptions, PhoneTokens } from "./phoneSignIn";
