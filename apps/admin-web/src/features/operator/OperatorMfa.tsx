import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { unwrap, type Schemas } from "@promarket/api-client";
import { useState, type FormEvent, type ReactNode } from "react";
import { useApi } from "../../api/ApiProvider";
import { errorMessage } from "../../api/errors";
import { Banner, Button, Card, cx, Dialog, Field, Input, Skeleton } from "../../shared/design-system";
import { QrCode } from "../security/QrCode";
import styles from "../security/security.module.css";

export type MfaStatus = Schemas["OperatorMfaStatus"];

export const mfaStatusKey = ["operator", "mfa"] as const;

/** The operator's second-factor state. A failed read (not an operator, an old API) is left to the routes, which refuse on their own. */
export function useMfaStatus() {
  const api = useApi();
  return useQuery({
    queryKey: mfaStatusKey,
    queryFn: () => unwrap(api.GET("/api/v1/platform/mfa")),
    retry: false,
  });
}

/**
 * The frame of every operator screen (SEC-3). Until an authenticator app is set up and this sign-in passed it, nothing
 * else of the console is shown: the API refuses every other route with the same rule.
 */
export function OperatorMfaGate({ children }: { children: ReactNode }) {
  const status = useMfaStatus();
  if (status.isPending) {
    return (
      <div aria-busy="true" className="tp-stack">
        <span className="tp-sr-only">טוענים…</span>
        <Skeleton height={48} />
        <Skeleton height={120} />
      </div>
    );
  }

  const state = status.data;
  if (state?.required && !state.enrolled) return <MfaEnroll first />;
  if (state?.required && !state.verified) return <MfaVerify />;
  return <>{children}</>;
}

const codeInput = cx("tp-ltr", styles.code);

/** The six digits, with spaces allowed. A recovery code (`ABCDE-FGHJK`) goes through the same call. */
const looksLikeCode = (value: string) =>
  /^\d{6}$/.test(value.replace(/\s/g, "")) || /^[A-Za-z0-9]{5}-?[A-Za-z0-9]{5}$/.test(value.trim());

/** Asks for a code from the authenticator app, or a recovery code, and passes this sign-in through the second factor. */
export function VerifyForm({ onDone, submitLabel = "אימות" }: { onDone?: () => void; submitLabel?: string }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [code, setCode] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const verify = useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/platform/mfa/verify", { body: { code: code.trim() } })),
    onSuccess: async () => {
      setCode("");
      await queryClient.invalidateQueries({ queryKey: ["operator"] });
      onDone?.();
    },
  });
  const formatError = looksLikeCode(code) ? null : "הקלידו את 6 הספרות מהאפליקציה, או קוד שחזור.";
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (!formatError) verify.mutate();
  };
  return (
    <form className="tp-stack" onSubmit={submit} noValidate>
      <Field
        label="הקוד מהאפליקציה"
        required
        help="הקוד מתחלף כל 30 שניות. אם אין לכם גישה לטלפון, הקלידו קוד שחזור. כל קוד שחזור תקף פעם אחת בלבד."
        error={
          verify.isError
            ? errorMessage(verify.error, "לא הצלחנו לאמת. נסו שוב.")
            : submitted
              ? (formatError ?? undefined)
              : undefined
        }
      >
        <Input
          className={codeInput}
          dir="ltr"
          autoComplete="one-time-code"
          maxLength={16}
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
      </Field>
      <div>
        <Button type="submit" icon="check" loading={verify.isPending}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

function MfaVerify() {
  return (
    <Card as="section" aria-labelledby="op-mfa-verify" className={cx("tp-stack", styles.page)}>
      <h1 id="op-mfa-verify">אימות דו־שלבי</h1>
      <p className="tp-muted">כדי לפתוח את מסך הצוות, הזינו קוד מאפליקציית האימות שלכם.</p>
      <VerifyForm />
    </Card>
  );
}

/** A step-up in a dialog: for a change or an export, a code from the last ten minutes. */
export function StepUpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="אימות מחדש"
      description="לשינוי או לייצוא נדרש קוד חדש מהאפליקציה. האימות תקף ל־10 דקות."
      actions={
        <Button variant="secondary" onClick={onClose}>
          סגירה
        </Button>
      }
    >
      <VerifyForm onDone={onClose} submitLabel="אימות" />
    </Dialog>
  );
}

/** Set up (or move) the authenticator app: the secret, its QR code, the first code, then the recovery codes. */
export function MfaEnroll({ first = false, onFinished }: { first?: boolean; onFinished?: () => void }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [enrollment, setEnrollment] = useState<Schemas["OperatorMfaEnrollment"] | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const begin = useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/platform/mfa/enrollment")),
    gcTime: 0,
    onSuccess: setEnrollment,
  });
  const confirm = useMutation({
    mutationFn: () =>
      unwrap(api.POST("/api/v1/platform/mfa/enrollment/confirm", { body: { code: code.replace(/\s/g, "") } })),
    gcTime: 0,
    onSuccess: (result) => {
      setCodes(result.codes);
      setEnrollment(null);
    },
  });

  if (codes)
    return (
      <RecoveryCodes
        codes={codes}
        onDone={() => void queryClient.invalidateQueries({ queryKey: ["operator"] }).then(onFinished)}
      />
    );

  const formatError = /^\d{6}$/.test(code.replace(/\s/g, "")) ? null : "הקלידו את 6 הספרות שמוצגות באפליקציה.";
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (!formatError) confirm.mutate();
  };

  return (
    <Card as="section" aria-labelledby="op-mfa-enroll" className={cx("tp-stack", styles.page)}>
      <h1 id="op-mfa-enroll">{first ? "הפעלת אימות דו־שלבי" : "החלפת מכשיר האימות"}</h1>
      {first && (
        <p className="tp-muted">
          מסך הצוות נפתח רק לאחר חיבור של אפליקציית אימות, כמו Google Authenticator או Microsoft Authenticator.
        </p>
      )}
      {!enrollment ? (
        <>
          {begin.isError && (
            <Banner tone="danger" icon="info">
              {errorMessage(begin.error, "לא הצלחנו להתחיל. נסו שוב.")}
            </Banner>
          )}
          <div>
            <Button icon="shield" loading={begin.isPending} onClick={() => begin.mutate()}>
              התחלה
            </Button>
          </div>
        </>
      ) : (
        <>
          <ol className="tp-stack" style={{ gap: 4, paddingInlineStart: "1.25em" }}>
            <li>פתחו את אפליקציית האימות ובחרו בהוספת חשבון.</li>
            <li>סרקו את הקוד, או הקלידו את המפתח שלידו.</li>
            <li>הקלידו כאן את הקוד בן 6 הספרות שהאפליקציה מציגה.</li>
          </ol>
          <div className={styles.setup}>
            <QrCode value={enrollment.provisioningUri} label="קוד QR להוספת החשבון לאפליקציית האימות" />
            <div className="tp-stack" style={{ gap: 6 }}>
              <span className="tp-label" id="op-mfa-secret-label">
                אי אפשר לסרוק? הקלידו את המפתח:
              </span>
              <code className={styles.secret} dir="ltr" aria-labelledby="op-mfa-secret-label">
                {enrollment.secret.replace(/(.{4})/g, "$1 ").trim()}
              </code>
              <span className="tp-caption tp-muted">אל תשתפו את המפתח עם אף אחד. הוא מוצג פעם אחת בלבד.</span>
            </div>
          </div>
          <form className="tp-stack" onSubmit={submit} noValidate>
            <Field
              label="הקוד מהאפליקציה"
              required
              error={
                confirm.isError
                  ? errorMessage(confirm.error, "לא הצלחנו להפעיל. נסו שוב.")
                  : submitted
                    ? (formatError ?? undefined)
                    : undefined
              }
            >
              <Input
                className={codeInput}
                dir="ltr"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={7}
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
            </Field>
            <div>
              <Button type="submit" icon="check" loading={confirm.isPending}>
                הפעלה
              </Button>
            </div>
          </form>
        </>
      )}
    </Card>
  );
}

/** The ten recovery codes, shown once: each opens one sign-in when the phone is gone. */
export function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  return (
    <Card as="section" aria-labelledby="op-mfa-codes" className={cx("tp-stack", styles.page)}>
      <h1 id="op-mfa-codes">קודי שחזור</h1>
      <Banner tone="warning" icon="info">
        שמרו את הקודים במקום בטוח, כמו מנהל סיסמאות או כספת, ולא בטלפון עצמו. כל קוד תקף פעם אחת, והקודים לא יוצגו שוב.
      </Banner>
      <ul
        className="tp-stack"
        dir="ltr"
        style={{ gap: 4, fontFamily: "var(--font-mono)", paddingInlineStart: 0, listStyle: "none" }}
      >
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div>
        <Button icon="check" onClick={onDone}>
          שמרתי את הקודים
        </Button>
      </div>
    </Card>
  );
}
