import {
  codeDigits,
  formatIsraeliMobileInput,
  israeliMobileE164,
  PhoneSignInError,
  type PhoneChallenge,
  type PhoneSignInErrorCode,
  type PhoneTokens,
} from "@promarket/api-client/auth";
import { TurnstileError } from "@promarket/api-client";
import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Banner, Button, Field, Input } from "../../shared/design-system";
import { turnstileToken } from "../../api/turnstile";
import styles from "./phone.module.css";

/**
 * The two calls the screen makes, so a test can hand it a fake API. Sign-in answers the session's tokens; adding a
 * phone to a signed-in account (`/me/phone`) answers the account.
 */
export interface PhoneSignInApi<T = PhoneTokens> {
  start(phone: string, turnstileToken?: string): Promise<PhoneChallenge>;
  verify(challengeId: string, code: string): Promise<T>;
}

export interface PhoneSignInScreenProps<T = PhoneTokens> {
  api: PhoneSignInApi<T>;
  title: ReactNode;
  subtitle: ReactNode;
  /** Gets the answer of `verify` once the code is right: the tokens the page adopts, or the account. */
  onSignedIn: (result: T) => void;
  /** The code step's button: "התחברות" for sign-in, "אימות" when a signed-in account adds its phone. */
  submitLabel?: string;
  /** Another way in (email and password), when this environment has one. */
  other?: ReactNode;
  /** Tests drive the resend timer. */
  tickMs?: number;
}

/** Hebrew text for each answer of the phone routes (docs/56 section 3). None says whether a phone has an account. */
export function phoneErrorText(code: PhoneSignInErrorCode, retryAfterSeconds: number | null = null): string {
  switch (code) {
    case "phone_invalid":
      return "מספר הנייד לא תקין. כתבו מספר ישראלי, למשל 050-2345678.";
    case "code_invalid":
      return "קוד האימות כולל 6 ספרות.";
    case "code_mismatch":
      return "הקוד לא נכון. בדקו את ההודעה ונסו שוב.";
    case "code_expired":
      return "תוקף הקוד פג. בקשו קוד חדש.";
    case "too_many_attempts":
      return "יותר מדי ניסיונות עם הקוד הזה. בקשו קוד חדש.";
    case "resend_too_soon":
      return retryAfterSeconds ? `אפשר לבקש קוד חדש בעוד ${retryAfterSeconds} שניות.` : "אפשר לבקש קוד חדש בעוד רגע.";
    case "rate_limited":
      return "יותר מדי בקשות. נסו שוב בעוד כמה דקות.";
    case "daily_limit":
      return "נשלחו יותר מדי קודים למספר הזה היום. נסו שוב מחר.";
    case "unavailable":
      return "ההתחברות עם הטלפון לא זמינה כרגע. נסו שוב מאוחר יותר.";
    case "captcha_failed":
      return "בדיקת האבטחה נכשלה. רעננו את הדף ונסו שוב.";
    case "captcha_unavailable":
      return "בדיקת האבטחה לא זמינה כרגע. נסו שוב בעוד כמה דקות.";
    case "delivery_failed":
      return "לא הצלחנו לשלוח את הקוד ב־WhatsApp. נסו שוב.";
    case "account_disabled":
      return "החשבון הזה הושבת. לפרטים פנו אלינו.";
    case "phone_in_use":
      return "המספר הזה כבר מחובר לחשבון אחר.";
    case "failed":
      return "לא הצלחנו להשלים את הפעולה. בדקו את החיבור ונסו שוב.";
  }
}

type Step = { name: "phone" } | { name: "code"; challenge: PhoneChallenge; phone: string };

/**
 * Phone sign-in in two steps (M-6): the mobile number, then the six digits from WhatsApp. The code boxes move on by
 * themselves, take a pasted code whole, send when the last digit is in, and offer a new code when the wait is over.
 * The phone and the code live in this component's memory only.
 */
export function PhoneSignInScreen<T = PhoneTokens>({
  api,
  title,
  subtitle,
  onSignedIn,
  other,
  submitLabel = "התחברות",
  tickMs = 1000,
}: PhoneSignInScreenProps<T>) {
  const [step, setStep] = useState<Step>({ name: "phone" });
  const [phone, setPhone] = useState("");
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "danger" | "info" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async (number: string, resend: boolean) => {
    setBusy(true);
    setNotice(null);
    try {
      const challenge = await api.start(number, await turnstileToken());
      setStep({ name: "code", challenge, phone: number });
      if (resend) setNotice({ tone: "success", text: "שלחנו קוד חדש." });
    } catch (error) {
      const failure = asError(error);
      if (failure.code === "phone_invalid") setPhoneError(phoneErrorText(failure.code));
      else setNotice({ tone: "danger", text: phoneErrorText(failure.code, failure.retryAfterSeconds) });
    } finally {
      setBusy(false);
    }
  };

  const submitPhone = (event: FormEvent) => {
    event.preventDefault();
    setPhoneError(null);
    if (!israeliMobileE164(phone)) return setPhoneError(phoneErrorText("phone_invalid"));
    void send(phone, false);
  };

  return (
    <main className="tp-page tp-page--center">
      <div className={`tp-card tp-stack ${styles.card}`}>
        <span className="tp-rail__logo" aria-hidden="true">
          P
        </span>
        <h1>{title}</h1>
        {step.name === "phone" ? (
          <>
            <p className="tp-muted">{subtitle}</p>
            <form className="tp-stack" onSubmit={submitPhone} noValidate>
              <Field label="מספר נייד" help="נשלח אליכם קוד ב־WhatsApp" error={phoneError}>
                <Input
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel-national"
                  dir="ltr"
                  className="tp-ltr"
                  placeholder="050-2345678"
                  value={phone}
                  onChange={(event) => setPhone(formatIsraeliMobileInput(event.target.value))}
                />
              </Field>
              {notice && (
                <Banner tone={notice.tone} icon="info">
                  {notice.text}
                </Banner>
              )}
              <Button type="submit" block loading={busy}>
                שליחת קוד
              </Button>
            </form>
            {other && <div className={styles.other}>{other}</div>}
          </>
        ) : (
          <CodeStep
            key={step.challenge.challengeId}
            challenge={step.challenge}
            notice={notice}
            busy={busy}
            tickMs={tickMs}
            submitLabel={submitLabel}
            onBack={() => {
              setStep({ name: "phone" });
              setNotice(null);
            }}
            onResend={() => void send(step.phone, true)}
            onVerify={async (code) => {
              setNotice(null);
              try {
                const tokens = await api.verify(step.challenge.challengeId, code);
                onSignedIn(tokens);
                return null;
              } catch (error) {
                const failure = asError(error);
                setNotice({ tone: "danger", text: phoneErrorText(failure.code, failure.retryAfterSeconds) });
                return failure.code;
              }
            }}
          />
        )}
      </div>
    </main>
  );
}

interface CodeStepProps {
  challenge: PhoneChallenge;
  notice: { tone: "danger" | "info" | "success"; text: string } | null;
  busy: boolean;
  tickMs: number;
  submitLabel: string;
  onBack: () => void;
  onResend: () => void;
  /** Null when signed in; the error code otherwise. */
  onVerify: (code: string) => Promise<PhoneSignInErrorCode | null>;
}

function CodeStep({ challenge, notice, busy, tickMs, submitLabel, onBack, onResend, onVerify }: CodeStepProps) {
  const length = challenge.codeLength || 6;
  const [digits, setDigits] = useState<string[]>(() => Array.from({ length }, () => ""));
  const [checking, setChecking] = useState(false);
  const [wait, setWait] = useState(challenge.resendAfterSeconds);
  const [spent, setSpent] = useState(false);
  // Bumped after a refused code: the first box takes the focus once the boxes are enabled again.
  const [round, setRound] = useState(0);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => boxes.current[0]?.focus(), [round]);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((seconds) => seconds - 1), tickMs);
    return () => clearTimeout(timer);
  }, [wait, tickMs]);

  const check = async (code: string) => {
    setChecking(true);
    const failure = await onVerify(code);
    setChecking(false);
    if (failure === null) return;
    // A code that can't succeed any more: the boxes stay closed until a new code comes.
    if (failure === "too_many_attempts" || failure === "code_expired") setSpent(true);
    setDigits(Array.from({ length }, () => ""));
    setRound((value) => value + 1);
  };

  const fill = (from: number, typed: string) => {
    const incoming = codeDigits(typed, length - from);
    if (!incoming) return;
    const next = [...digits];
    for (let i = 0; i < incoming.length; i++) next[from + i] = incoming[i]!;
    setDigits(next);
    const target = Math.min(from + incoming.length, length - 1);
    boxes.current[target]?.focus();
    if (next.every((digit) => digit !== "")) void check(next.join(""));
  };

  const onKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Backspace" && !digits[index] && index > 0) {
      event.preventDefault();
      const next = [...digits];
      next[index - 1] = "";
      setDigits(next);
      boxes.current[index - 1]?.focus();
    }
  };

  const onPaste = (index: number, event: ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    fill(index, event.clipboardData.getData("text"));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (digits.every((digit) => digit !== "")) void check(digits.join(""));
  };

  const via = challenge.channel === "whatsapp" ? "ב־WhatsApp" : "";

  return (
    <form className="tp-stack" onSubmit={submit} noValidate>
      <p className="tp-muted">
        שלחנו קוד {via} למספר <bdi dir="ltr">{challenge.maskedPhone}</bdi>
      </p>
      {challenge.channel === "local" && (
        <Banner tone="info" icon="info">
          סביבת פיתוח: הקוד לא נשלח ב־WhatsApp. הוא מופיע בטרמינל של ה־API.
        </Banner>
      )}
      <fieldset className={styles.codeGroup} disabled={checking || spent}>
        <legend className={styles.legend}>קוד אימות בן {length} ספרות</legend>
        <div className={styles.boxes} dir="ltr">
          {digits.map((digit, index) => (
            <input
              key={index}
              ref={(element) => {
                boxes.current[index] = element;
              }}
              className={styles.box}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={length}
              autoComplete={index === 0 ? "one-time-code" : "off"}
              aria-label={`ספרה ${index + 1} מתוך ${length}`}
              value={digit}
              onChange={(event) => {
                const value = event.target.value;
                if (value === "") {
                  const next = [...digits];
                  next[index] = "";
                  setDigits(next);
                } else fill(index, value.replace(digit, "") || value);
              }}
              onKeyDown={(event) => onKeyDown(index, event)}
              onPaste={(event) => onPaste(index, event)}
              onFocus={(event) => event.target.select()}
            />
          ))}
        </div>
      </fieldset>
      <div aria-live="polite">
        {notice && (
          <Banner tone={notice.tone} icon="info">
            {notice.text}
          </Banner>
        )}
      </div>
      <Button type="submit" block loading={checking} disabled={spent || digits.some((digit) => digit === "")}>
        {submitLabel}
      </Button>
      <div className={styles.actions}>
        <Button type="button" variant="ghost" onClick={onBack}>
          שינוי מספר
        </Button>
        <Button type="button" variant="ghost" disabled={wait > 0 || busy} loading={busy} onClick={onResend}>
          {wait > 0 ? (
            <>
              קוד חדש בעוד <bdi className={styles.timer}>{formatWait(wait)}</bdi>
            </>
          ) : (
            "שליחת קוד חדש"
          )}
        </Button>
      </div>
    </form>
  );
}

function formatWait(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function asError(error: unknown): PhoneSignInError {
  if (error instanceof TurnstileError) {
    return new PhoneSignInError(
      error.code === "load" || error.code === "unconfigured" ? "captcha_unavailable" : "captcha_failed",
    );
  }
  return error instanceof PhoneSignInError ? error : new PhoneSignInError("failed");
}
