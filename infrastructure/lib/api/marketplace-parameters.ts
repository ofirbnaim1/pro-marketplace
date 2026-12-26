import { ProMarketEnvironmentConfig } from "../../config/environment-config";

/**
 * The review verification numbers' data key (docs/55, ADR-0026): one SSM SecureString per key version under this
 * prefix, under the account's default aws/ssm key (no customer-managed KMS key, $0). A person writes each version
 * (32 random bytes, base64; see docs/59); the stacks only name the path. The API encrypts a business's verification
 * number with the current version and opens it with the version stored on the row.
 */
export function verificationDataKeyPrefix(config: ProMarketEnvironmentConfig): string {
  return `/promarket/${config.environmentName}/verification/data-key/`;
}

/** The version new numbers are encrypted with; reads use each row's own version. */
export const VERIFICATION_DATA_KEY_CURRENT_VERSION = "1";

/**
 * Every version the API may read. A rotation adds the new version here before moving the current one, and drops the
 * old one once no row uses it, so the grant names exact parameters and no wildcard.
 */
export const VERIFICATION_DATA_KEY_READABLE_VERSIONS = ["1"] as const;

/**
 * The key that binds a phone sign-in code to its challenge (docs/56 section 3): an SSM SecureString holding 32 or
 * more random bytes, base64, written by a person. Phone sign-in answers 503 until the phone pool is approved (D-5),
 * so the parameter may stay unwritten; the API reads it by name only.
 */
export function phoneSignInKeyParameterName(config: ProMarketEnvironmentConfig): string {
  return `/promarket/${config.environmentName}/phone-sign-in/key`;
}
