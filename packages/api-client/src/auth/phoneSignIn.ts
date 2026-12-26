/**
 * Phone sign-in (docs/56 section 3, decision D-2): a six-digit code by WhatsApp. The browser talks only to our API:
 * `POST /api/v1/auth/phone/start`, then `/verify`, which answers the session's tokens for `AuthClient.adoptPhone`.
 * The phone and the code live in the screen's memory only; nothing here logs or stores them.
 */

import { TURNSTILE_HEADER } from "../turnstile";

/** The code screen's facts: never the code, never whether the phone has an account. */
export interface PhoneChallenge {
  challengeId: string;
  maskedPhone: string;
  /** `whatsapp`; `local` in local development (the code is in the API's terminal). */
  channel: string;
  expiresAt: string;
  resendAfterSeconds: number;
  codeLength: number;
}

export interface PhoneTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  accountCreated: boolean;
}

export type PhoneSignInErrorCode =
  | "phone_invalid"
  | "code_invalid"
  | "code_mismatch"
  | "code_expired"
  | "too_many_attempts"
  | "resend_too_soon"
  | "rate_limited"
  | "daily_limit"
  | "unavailable"
  | "captcha_failed"
  | "captcha_unavailable"
  | "delivery_failed"
  | "account_disabled"
  | "phone_in_use"
  | "failed";

export class PhoneSignInError extends Error {
  constructor(
    readonly code: PhoneSignInErrorCode,
    /** Seconds to wait, from `Retry-After`, for `resend_too_soon` and `rate_limited`. */
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(code);
    this.name = "PhoneSignInError";
  }
}

const problemCodes: Record<string, PhoneSignInErrorCode> = {
  "phone.invalid": "phone_invalid",
  "phone_sign_in.code_invalid": "code_invalid",
  "phone_sign_in.code_mismatch": "code_mismatch",
  "phone_sign_in.code_expired": "code_expired",
  "phone_sign_in.too_many_attempts": "too_many_attempts",
  "phone_sign_in.resend_too_soon": "resend_too_soon",
  rate_limited: "rate_limited",
  "phone_sign_in.daily_limit": "daily_limit",
  "phone_sign_in.unavailable": "unavailable",
  // The day's send budget is used up (OPS-1): to the person it is the same as "off for now".
  "phone_sign_in.budget_exhausted": "unavailable",
  "captcha.required": "captcha_failed",
  "captcha.failed": "captcha_failed",
  "captcha.unavailable": "captcha_unavailable",
  "phone_sign_in.delivery_failed": "delivery_failed",
  "account.disabled": "account_disabled",
  "phone.in_use": "phone_in_use",
};

export interface PhoneSignInOptions {
  /** API origin; `""` for the same origin. */
  apiUrl: string;
  fetch?: typeof globalThis.fetch;
}

/** The two anonymous calls of the sign-in screen. */
export class PhoneSignIn {
  private readonly apiUrl: string;
  private readonly fetchFn: typeof globalThis.fetch;

  constructor(options: PhoneSignInOptions) {
    this.apiUrl = options.apiUrl.replace(/\/+$/, "");
    this.fetchFn = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  /** `turnstileToken`: from `getTurnstileToken` (OPS-1); the API refuses a code request without one. */
  start(phone: string, turnstileToken?: string): Promise<PhoneChallenge> {
    return this.post<PhoneChallenge>("/api/v1/auth/phone/start", { phone }, turnstileToken);
  }

  verify(challengeId: string, code: string): Promise<PhoneTokens> {
    return this.post<PhoneTokens>("/api/v1/auth/phone/verify", { challengeId, code });
  }

  private async post<T>(path: string, body: unknown, turnstileToken?: string): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchFn(`${this.apiUrl}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(turnstileToken ? { [TURNSTILE_HEADER]: turnstileToken } : {}),
        },
        body: JSON.stringify(body),
      });
    } catch {
      throw new PhoneSignInError("failed");
    }
    return readAnswer<T>(response);
  }
}

/** The {@link PhoneSignInError} a Problem code of a phone route stands for (`failed` for any other code). */
export function phoneSignInError(
  code: string | null | undefined,
  retryAfterSeconds: number | null = null,
): PhoneSignInError {
  return new PhoneSignInError((code && problemCodes[code]) || "failed", retryAfterSeconds);
}

/** The answer of a phone route, or the {@link PhoneSignInError} its Problem Details stand for. */
export async function readAnswer<T>(response: Response): Promise<T> {
  if (response.ok) return (await response.json()) as T;
  let code: string | null = null;
  try {
    const problem = (await response.json()) as { code?: unknown };
    code = typeof problem.code === "string" ? problem.code : null;
  } catch {
    // Not Problem Details: an outage or a proxy page.
  }
  const retryAfter = Number(response.headers.get("Retry-After"));
  throw phoneSignInError(code, Number.isFinite(retryAfter) && retryAfter > 0 ? Math.ceil(retryAfter) : null);
}

/**
 * The phone as the API will read it, or null when it can't be an Israeli mobile: `05X-XXXXXXX`, `05XXXXXXXX`,
 * `+9725XXXXXXXX` or `9725XXXXXXXX`, with spaces, dashes or dots. The API decides; this only stops an obvious typo
 * before a round trip.
 */
export function israeliMobileE164(input: string): string | null {
  const digits = input.replace(/[\s\-.()]/g, "");
  const local = /^05\d{8}$/.test(digits)
    ? digits.slice(1)
    : /^\+?9725\d{8}$/.test(digits)
      ? digits.replace(/^\+?972/, "")
      : null;
  return local ? `+972${local}` : null;
}

/** As people write it: digits grouped `050-123-4567` while typing, only digits, `+` and one dash group kept. */
export function formatIsraeliMobileInput(input: string): string {
  const digits = input.replace(/[^\d+]/g, "");
  if (digits.startsWith("+") || digits.startsWith("972")) return digits.slice(0, 13);
  const d = digits.slice(0, 10);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}-${d.slice(3)}`;
  return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
}

/** The digits of a pasted or typed code, at most `length` of them ("123 456", "Your code: 123456"). */
export function codeDigits(input: string, length = 6): string {
  return input.replace(/\D/g, "").slice(0, length);
}
