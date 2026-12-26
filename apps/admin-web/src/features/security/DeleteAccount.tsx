import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ProMarketApiError, unwrap } from "@promarket/api-client";
import { useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router";
import { confirmsAccount, contactOf, useAccount, type MyMembership } from "../../account/account";
import { useApi } from "../../api/ApiProvider";
import { errorMessage, hasCode } from "../../api/errors";
import { useAuth } from "../../auth/AuthProvider";
import { Banner, Button, Card, Dialog, Field, Input } from "../../shared/design-system";

/** The studios a 409 `account.sole_owner` names, from GET /me (docs/32 section 9). */
export function soleOwnerStudios(error: unknown, memberships: MyMembership[]): MyMembership["organization"][] {
  if (!(error instanceof ProMarketApiError) || error.code !== "account.sole_owner") return [];
  const ids = (error.problem as { organizationIds?: unknown } | null)?.organizationIds;
  if (!Array.isArray(ids)) return [];
  return memberships.flatMap((membership) =>
    ids.includes(membership.organization.id) ? [membership.organization] : [],
  );
}

/** The account page's last card: delete this login (A-1, A-2), the same flow as the member app's profile. */
export function DeleteAccountCard() {
  const [open, setOpen] = useState(false);
  return (
    <Card as="section" aria-labelledby="delete-account" className="tp-stack">
      <h2 id="delete-account">מחיקת החשבון</h2>
      <p className="tp-muted">
        ההתחברות והגישה לכל העסקים נמחקות. הרשומה שלכם בכל עסק נשארת אצלו. מי שהוא הבעלים היחיד של עסק צריך להעביר קודם
        את הבעלות.
      </p>
      <div>
        <Button variant="danger" onClick={() => setOpen(true)}>
          מחיקת החשבון
        </Button>
      </div>
      {open && <DeleteAccountDialog onClose={() => setOpen(false)} />}
    </Card>
  );
}

function DeleteAccountDialog({ onClose }: { onClose: () => void }) {
  const api = useApi();
  const me = useAccount();
  const queryClient = useQueryClient();
  const { client } = useAuth();
  const { pathname } = useLocation();
  const [typed, setTyped] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const remove = useMutation({
    mutationFn: () => unwrap(api.DELETE("/api/v1/me", { body: { confirmEmail: typed.trim() } })),
    onSuccess: () => {
      queryClient.clear();
      client?.signOut();
    },
  });
  const matches = confirmsAccount(typed, me);
  const stepUp = hasCode(remove.error, "auth.step_up_required");
  const owned = soleOwnerStudios(remove.error, me.memberships);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (matches) remove.mutate();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="מחיקת החשבון"
      description="ההתחברות תימחק לצמיתות. אי אפשר לבטל את הפעולה."
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            ביטול
          </Button>
          <Button type="submit" form="delete-account-form" variant="danger" loading={remove.isPending}>
            מחיקת החשבון
          </Button>
        </>
      }
    >
      <form id="delete-account-form" className="tp-stack" onSubmit={submit} noValidate>
        <p>
          <strong>נמחקים:</strong> ההתחברות, הגישה לכל העסקים וההתראות בטלפון.
        </p>
        <p>
          <strong>נשארים בעסק:</strong> הרשומה שלכם, הפניות וההודעות שהעסק שלח. אלה הרשומות של העסק. אפשר לבקש ממנו
          למחוק אותן.
        </p>
        <Field
          label={me.email ? "כתובת האימייל של החשבון" : "מספר הטלפון של החשבון"}
          required
          help={
            <>
              כדי לאשר, כתבו <bdi dir="ltr">{contactOf(me)}</bdi>
            </>
          }
          error={
            submitted && !matches
              ? me.email
                ? "כתבו את כתובת האימייל של החשבון, בדיוק כפי שהיא מופיעה."
                : "כתבו את מספר הטלפון של החשבון."
              : undefined
          }
        >
          <Input
            type="email"
            dir="ltr"
            autoComplete="off"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
        </Field>
        {owned.length > 0 ? (
          <Banner tone="warning" icon="info">
            <span>
              אין בעלים נוסף מלבדכם ב{owned.length === 1 ? "עסק הזה" : "עסקים האלה"}. לפני המחיקה העבירו את הבעלות לחבר
              צוות אחר, מתפריט הפעולות שלו בדף הצוות:
            </span>
            <ul>
              {owned.map((organization) => (
                <li key={organization.id}>
                  <Link to={`/o/${organization.slug}`}>
                    העברת הבעלות ב<bdi>{organization.displayName}</bdi>
                  </Link>
                </li>
              ))}
            </ul>
          </Banner>
        ) : (
          remove.isError && (
            <Banner tone={stepUp ? "warning" : "danger"} icon="info">
              {errorMessage(remove.error, "לא הצלחנו למחוק את החשבון. נסו שוב.")}
            </Banner>
          )
        )}
        {stepUp && (
          <Button variant="secondary" icon="user" onClick={() => void client?.signIn(pathname, "reauthenticate")}>
            התחברות מחדש
          </Button>
        )}
      </form>
    </Dialog>
  );
}
