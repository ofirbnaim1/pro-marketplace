import { useId, useState, type ReactNode } from "react";
import { formatLegalDate } from "./version";

/**
 * The screen between a signed-in person and the app until they accept the current terms and privacy policy: the first
 * time (an unticked box, never pre-ticked, worded "קראתי את התקנון ואת מדיניות הפרטיות, והם מקובלים עליי"), and again when a newer version exists. Presentational: each app wires its
 * own API call and sign-out. The two texts open in a new tab so what was typed or chosen here is not lost.
 */
export function TermsGateScreen({
  update,
  version,
  effectiveDate,
  audience,
  pending,
  error,
  onAccept,
  signOut,
}: {
  /** The person accepted an older version before: the text says the terms changed. */
  update: boolean;
  version: string;
  effectiveDate: string;
  audience: "customer" | "business";
  pending: boolean;
  /** The failure of the last try, in Hebrew. */
  error: string | null;
  onAccept: () => void;
  /** The app's sign-out button, so a person who disagrees can leave. */
  signOut: ReactNode;
}) {
  const [checked, setChecked] = useState(false);
  const [missing, setMissing] = useState(false);
  const checkId = useId();
  const messageId = `${checkId}-message`;

  const submit = () => {
    if (!checked) {
      setMissing(true);
      return;
    }
    onAccept();
  };

  return (
    <main className="tp-page tp-page--center">
      <form
        className="tp-card tp-stack"
        style={{ maxWidth: 560 }}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        noValidate
      >
        <span className="tp-eyebrow">ProMarket</span>
        <h1>{update ? "התקנון עודכן" : "לפני שממשיכים"}</h1>
        {update ? (
          <p>
            התקנון ומדיניות הפרטיות עודכנו (גרסה <bdi>{version}</bdi>, בתוקף מ־{formatLegalDate(effectiveDate)}). כדי
            להמשיך להשתמש ב־ProMarket צריך לאשר את הנוסח החדש.
          </p>
        ) : (
          <p>כדי להשתמש ב־ProMarket צריך לאשר את התקנון ואת מדיניות הפרטיות.</p>
        )}
        {audience === "business" && (
          <p className="tp-muted">
            לבעלי עסקים: התקנון כולל פרקים על המנוי, על הביקורות ועל המענה לפניות. בתפריט יש גם מסך „הכללים שלכם” עם
            תקציר.
          </p>
        )}
        <div className={missing ? "tp-field tp-field--invalid" : "tp-field"}>
          <label className="tp-check" htmlFor={checkId}>
            <input
              id={checkId}
              type="checkbox"
              checked={checked}
              aria-invalid={missing || undefined}
              aria-describedby={missing ? messageId : undefined}
              onChange={(event) => {
                setChecked(event.target.checked);
                if (event.target.checked) setMissing(false);
              }}
            />
            <span>
              קראתי את{" "}
              <a href="/terms" target="_blank" rel="noopener">
                התקנון
              </a>{" "}
              ואת{" "}
              <a href="/privacy" target="_blank" rel="noopener">
                מדיניות הפרטיות
              </a>
              , והם מקובלים עליי
            </span>
          </label>
          {missing && (
            <p id={messageId} className="tp-field__help" role="alert">
              כדי להמשיך, סמנו שקראתם ואתם מסכימים.
            </p>
          )}
        </div>
        {error && (
          <div role="alert" className="tp-banner tp-banner--danger">
            <div>{error}</div>
          </div>
        )}
        <div className="tp-row">
          <button
            type="submit"
            className={pending ? "tp-btn tp-btn--loading" : "tp-btn"}
            aria-busy={pending || undefined}
            aria-disabled={pending || undefined}
          >
            המשך
          </button>
          {signOut}
        </div>
      </form>
    </main>
  );
}
