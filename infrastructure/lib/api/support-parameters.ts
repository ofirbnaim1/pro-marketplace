import { ProMarketEnvironmentConfig } from "../../config/environment-config";

/**
 * The support contact the console shows under "עזרה ויצירת קשר" (board #584,
 * PL-4): a plain String parameter, an email address or an https link, that a
 * person writes with one command (docs/runbooks/kris-pilot-steps.md). The stack
 * only names it; a missing parameter means no contact is shown.
 */
export function supportContactParameterName(config: ProMarketEnvironmentConfig): string {
  return `/promarket/${config.environmentName}/support/contact`;
}

/**
 * The review requests' phone-hash pepper (docs/55 section 8, SEC-1 F-7): a SecureString of 32+ random bytes as base64,
 * written once by a person (docs/58 E-1), never in the repository. The stack only names it and lets the API read it.
 */
export function reviewPhonePepperParameterName(config: ProMarketEnvironmentConfig): string {
  return `/promarket/${config.environmentName}/review-phone-pepper`;
}
