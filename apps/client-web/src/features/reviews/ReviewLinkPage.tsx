import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ProMarketApiError, unwrap, type Schemas } from "@promarket/api-client";
import { useEffect, useState } from "react";
import { meKey, useMe } from "../../account/account";
import { useApi } from "../../api/ApiProvider";
import { errorMessage, hasCode } from "../../api/errors";
import { useAuth } from "../../auth/AuthProvider";
import { SignInButtons } from "../../auth/SignInButtons";
import { Banner, Button, ButtonLink, Field, Input, Skeleton, Textarea } from "../../shared/design-system";
import { needsName } from "../../shared/NameField";
import { useLinkSecret } from "../../shared/utilities/linkSecret";
import { StarInput } from "./Stars";
import { looksLikeReviewToken, scoreParameters } from "./reviews";
import styles from "./reviews.module.css";

type Preview = Schemas["ReviewLinkPreview"];
type ScoreField = (typeof scoreParameters)[number]["field"];

/**
 * Writing a review from a review link, `<app>/r#<token>` (docs/51 section 3, docs/55 section 3, task M-8). The token
 * waits in sessionStorage through sign-in. Anyone sees which business the link is for; writing needs a signed-in
 * account with a name and, for a link the business sent to a phone, that phone number (rule R-4).
 */
export function ReviewLinkPage() {
  const { secret, clear } = useLinkSecret("review");
  if (!secret || !looksLikeReviewToken(secret)) return <BadLink />;
  return <ReviewLink token={secret} onUsed={clear} />;
}

function ReviewLink({ token, onUsed }: { token: string; onUsed: () => void }) {
  const api = useApi();
  const { isSignedIn } = useAuth();
  const preview = useQuery({
    queryKey: ["review-link", token],
    queryFn: () => unwrap(api.POST("/api/v1/public/review-links/preview", { body: { token } })),
    retry: false,
  });
  const gone =
    preview.error instanceof ProMarketApiError && (preview.error.status === 404 || preview.error.status === 410);
  useEffect(() => {
    if (gone) onUsed();
  }, [gone, onUsed]);

  if (preview.isPending) {
    return (
      <main className="tp-page tp-page--center" aria-busy="true">
        <span className="tp-sr-only">טוענים את הקישור…</span>
        <Skeleton height={260} />
      </main>
    );
  }
  if (preview.isError) {
    if (hasCode(preview.error, "review_request.used")) return <Done title="כבר כתבת ביקורת בקישור הזה" />;
    if (hasCode(preview.error, "review_request.expired"))
      return <BadLink message="פג התוקף של הקישור. בקשו מבעל המקצוע קישור חדש." />;
    if (gone) return <BadLink />;
    return <BadLink message={errorMessage(preview.error, "לא הצלחנו לפתוח את הקישור. נסו שוב.")} />;
  }

  if (!isSignedIn) {
    return (
      <main className="tp-page tp-page--center">
        <div className="tp-card tp-stack">
          <span className="tp-eyebrow">ביקורת</span>
          <h1>
            איך היה עם <bdi>{preview.data.businessName}</bdi>?
          </h1>
          <p className="tp-muted">
            כדי שהביקורות יהיו אמינות, רק לקוחות אמיתיים כותבים אותן. התחברו או הירשמו, ונחזור לכאן.
          </p>
          <SignInButtons returnTo="/r" />
        </div>
      </main>
    );
  }

  return <ReviewForm token={token} preview={preview.data} onUsed={onUsed} />;
}

function ReviewForm({ token, preview, onUsed }: { token: string; preview: Preview; onUsed: () => void }) {
  const api = useApi();
  const me = useMe();
  const queryClient = useQueryClient();
  const askName = needsName(me.data?.displayName);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  // An account with a verified phone (phone sign-in) is matched by it on the server; the box shows only if the link
  // was sent to another number, so the customer can type the one it went to.
  const [otherPhone, setOtherPhone] = useState(false);
  const askPhone = preview.needsPhone && (!me.data?.phoneVerified || otherPhone);
  const [text, setText] = useState("");
  const [scores, setScores] = useState<Record<ScoreField, number | null>>({
    scoreQuality: null,
    scorePrice: null,
    scoreTime: null,
    scoreAttitude: null,
  });
  const [checked, setChecked] = useState(false);

  const write = useMutation({
    mutationFn: async () => {
      if (askName) await unwrap(api.PATCH("/api/v1/me", { body: { displayName: name.trim() } }));
      return unwrap(
        api.POST("/api/v1/reviews", {
          body: {
            token,
            phone: askPhone ? phone : null,
            scoreQuality: scores.scoreQuality!,
            scorePrice: scores.scorePrice!,
            scoreTime: scores.scoreTime!,
            scoreAttitude: scores.scoreAttitude!,
            text: text.trim() || null,
          },
        }),
      );
    },
    onError: (error) => {
      if (hasCode(error, "review_request.phone_mismatch", "phone.invalid") && !otherPhone) {
        // The box appears empty: say why it is there rather than that it is empty.
        setOtherPhone(true);
        setChecked(false);
      }
    },
    onSuccess: async () => {
      onUsed();
      await queryClient.invalidateQueries({ queryKey: meKey });
      await queryClient.invalidateQueries({ queryKey: ["public-reviews", preview.businessSlug] });
    },
  });

  if (write.isSuccess) return <Done title="תודה! הביקורת פורסמה" slug={write.data.businessSlug} />;
  if (hasCode(write.error, "review_request.used")) return <Done title="כבר כתבת ביקורת בקישור הזה" />;

  const missingScore = scoreParameters.some((p) => scores[p.field] === null);
  const nameError =
    checked && askName && !name.trim()
      ? "כתבו את השם שלכם. בביקורת יופיעו השם הפרטי והאות הראשונה של שם המשפחה."
      : undefined;
  const phoneError =
    checked && askPhone && phone.replace(/\D/g, "").length < 9 ? "כתבו את מספר הטלפון שאליו נשלח הקישור." : undefined;

  const submit = () => {
    setChecked(true);
    if (missingScore || nameError || (askPhone && phone.replace(/\D/g, "").length < 9)) return;
    if (askName && !name.trim()) return;
    write.mutate();
  };

  return (
    <main className="tp-page">
      <form
        className={`tp-card ${styles.form}`}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <span className="tp-eyebrow">ביקורת</span>
        <h1>
          איך היה עם <bdi>{preview.businessName}</bdi>?
        </h1>
        <p className="tp-muted">
          הביקורת מתפרסמת בעמוד העסק עם השם הפרטי שלכם והאות הראשונה של שם המשפחה. העסק יכול להגיב פעם אחת, אבל לא לערוך
          או למחוק.
        </p>

        {scoreParameters.map((parameter) => (
          <StarInput
            key={parameter.field}
            label={parameter.label}
            value={scores[parameter.field]}
            error={checked && scores[parameter.field] === null}
            onChange={(value) => setScores((current) => ({ ...current, [parameter.field]: value }))}
          />
        ))}
        {checked && missingScore && (
          <Banner tone="warning" icon="info">
            דרגו כל אחד מארבעת הנושאים.
          </Banner>
        )}

        <Field label="מה תרצו לספר?" help="לא חובה. עד 2000 תווים, בלי פרטים אישיים.">
          <Textarea value={text} onChange={(event) => setText(event.target.value)} maxLength={2000} rows={5} />
        </Field>

        {askName && (
          <Field
            label="איך קוראים לך?"
            help="בביקורת יופיעו השם הפרטי והאות הראשונה של שם המשפחה"
            error={nameError}
            required
          >
            <Input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" maxLength={100} />
          </Field>
        )}

        {askPhone && (
          <Field
            label="מספר הטלפון שלך"
            help="המספר שאליו בעל המקצוע שלח את הקישור. הוא לא מתפרסם."
            error={
              phoneError ??
              (hasCode(write.error, "review_request.phone_mismatch", "phone.invalid") &&
              (phone || !me.data?.phoneVerified)
                ? "המספר לא תואם למספר שאליו נשלח הקישור."
                : hasCode(write.error, "review_request.phone_mismatch")
                  ? "הקישור נשלח למספר אחר מזה של החשבון. כתבו את המספר שאליו הוא נשלח."
                  : undefined)
            }
            required
          >
            <Input
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              dir="ltr"
              maxLength={20}
            />
          </Field>
        )}

        {write.isError && !hasCode(write.error, "review_request.phone_mismatch", "phone.invalid") && (
          <Banner tone="danger" icon="info">
            {reviewError(write.error)}
          </Banner>
        )}

        <Button type="submit" block loading={write.isPending}>
          פרסום הביקורת
        </Button>
      </form>
    </main>
  );
}

function reviewError(error: unknown): string {
  if (hasCode(error, "review.too_soon")) return "כבר כתבת ביקורת על העסק הזה ב־90 הימים האחרונים.";
  if (hasCode(error, "review.name_required")) return "כתבו את השם שלכם, כדי שהביקורת תפורסם בשמכם.";
  if (hasCode(error, "review.own_business")) return "אי אפשר לכתוב ביקורת על עסק שאתם חלק מהצוות שלו.";
  if (hasCode(error, "review_request.wrong_account"))
    return "הקישור הזה שייך לחשבון אחר. התחברו עם החשבון שממנו פניתם לעסק.";
  if (hasCode(error, "review_request.expired")) return "פג התוקף של הקישור. בקשו מבעל המקצוע קישור חדש.";
  return errorMessage(error, "לא הצלחנו לפרסם את הביקורת. נסו שוב.");
}

function Done({ title, slug }: { title: string; slug?: string }) {
  return (
    <main className="tp-page tp-page--center">
      <div className="tp-card tp-stack">
        <h1>{title}</h1>
        {slug ? (
          <ButtonLink to={`/p/${slug}`} block>
            לעמוד העסק
          </ButtonLink>
        ) : (
          <ButtonLink to="/" variant="secondary" block>
            לדף הבית
          </ButtonLink>
        )}
      </div>
    </main>
  );
}

function BadLink({ message = "הקישור לא תקין. בקשו מבעל המקצוע קישור חדש." }: { message?: string }) {
  return (
    <main className="tp-page tp-page--center tp-stack">
      <Banner tone="danger" icon="info">
        {message}
      </Banner>
      <ButtonLink to="/" variant="secondary">
        לדף הבית
      </ButtonLink>
    </main>
  );
}
