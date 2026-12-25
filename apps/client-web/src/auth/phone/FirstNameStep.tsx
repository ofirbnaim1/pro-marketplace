import { useState, type FormEvent } from "react";
import { useUpdateMe } from "../../account/account";
import { errorMessage } from "../../api/errors";
import { Banner, Button, Field, Input } from "../../shared/design-system";
import styles from "./phone.module.css";

/**
 * Right after a new phone sign-up (M-6): the first name, so a business never sees an anonymous "customer". It can be
 * skipped here; the contact form asks for it again before the first inquiry, since an inquiry needs it.
 */
export function FirstNameStep({ onDone }: { onDone: () => void }) {
  const update = useUpdateMe();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return setError("כתבו את השם הפרטי שלכם, או דלגו בינתיים.");
    setError(null);
    update.mutate({ displayName: name.trim() }, { onSuccess: onDone });
  };

  return (
    <main className="tp-page tp-page--center">
      <div className={`tp-card tp-stack ${styles.card}`}>
        <span className="tp-rail__logo" aria-hidden="true">
          P
        </span>
        <h1>איך קוראים לך?</h1>
        <p className="tp-muted">בעלי המקצוע יראו את השם כשתפנו אליהם. אפשר לשנות אותו אחר כך בפרופיל.</p>
        <form className="tp-stack" onSubmit={submit} noValidate>
          <Field label="שם פרטי" error={error}>
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="given-name"
              maxLength={100}
              autoFocus
            />
          </Field>
          {update.isError && (
            <Banner tone="danger" icon="info">
              {errorMessage(update.error, "לא הצלחנו לשמור את השם. נסו שוב.")}
            </Banner>
          )}
          <Button type="submit" block loading={update.isPending}>
            המשך
          </Button>
          <Button type="button" variant="ghost" block onClick={onDone}>
            דילוג
          </Button>
        </form>
      </div>
    </main>
  );
}
