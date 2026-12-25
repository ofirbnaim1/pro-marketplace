import { ProMarketEnvironmentConfig } from "../../config/environment-config";

/**
 * The Cloudflare Turnstile secret key (OPS-1): an SSM SecureString that a person writes
 * (docs/runbooks/abuse-protection.md). The stack only names it and lets the API read that one name; until it is
 * written the API's protected forms answer 503 `captcha.unavailable` (fail closed), and the deploy never waits for it.
 */
export function turnstileSecretParameterName(config: ProMarketEnvironmentConfig): string {
  return `/promarket/${config.environmentName}/turnstile/secretKey`;
}
