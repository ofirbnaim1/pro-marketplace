import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ProMarketApiError, unwrap, type Schemas } from "@promarket/api-client";
import { phoneSignInError, type PhoneChallenge } from "@promarket/api-client/auth";
import { useEffect, useMemo, useState } from "react";
import { meKey, useMe } from "../../account/account";
import { useApi } from "../../api/ApiProvider";
import { errorMessage, hasCode } from "../../api/errors";
import { turnstileParams } from "../../api/turnstile";
import { useAuth } from "../../auth/AuthProvider";
import { SignInButtons } from "../../auth/SignInButtons";
import { PhoneSignInScreen, type PhoneSignInApi } from "../../auth/phone/PhoneSignInScreen";
import { Banner, Button, ButtonLink, Field, Input, Skeleton, Textarea } from "../../shared/design-system";
import { needsName } from "../../shared/NameField";
import { useLinkSecret } from "../../shared/utilities/linkSecret";
import { TermsGate } from "../legal/TermsGate";
import { StarInput } from "./Stars";
import { looksLikeReviewToken, scoreParameters } from "./reviews";
import styles from "./reviews.module.css";

type Preview = Schemas["ReviewLinkPreview"];
type ScoreField = (typeof scoreParameters)[number]["field"];

/**
 * Writing a review from a review link, `<app>/r#<token>` (docs/51 section 3, docs/55 section 3, task M-8). The token
 * waits in sessionStorage through sign-in. Anyone sees which business the link is for; writing needs a signed-in
 * account with a name and, for a link the business sent to a phone, that phone (rule R-4). Where phone sign-in is on
 * (`needsVerifiedPhone`, decided 2026-12-25) only the account's phone verified by a code counts: an account without
 * one verifies it here first (`/me/phone`) and comes back to the form; elsewhere the number may be typed.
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
    if (hasCode(preview.error, "review_request.used")) return <Done title="כבר נכתבה ביקורת בקישור הזה" />;
    if (hasCode(preview.error, "review_request.expired"))
      return <BadLink message="פג התוקף של הקישור. בקשו מהעסק קישור חדש." />;
    if (gone) return <BadLink />;
    return <BadLink message={errorMessage(preview.error, "לא הצלחנו לפתוח את הקישור. נסו שוב.")} />;
  }

  if (!isSignedIn) {
    return (
      <main className="tp-page tp-page--center">
        <div className="tp-card tp-stack">
          <span className="tp-eyebrow">ביקורת</span>
          <h1>
            איך הייתה העבודה עם <bdi>{preview.data.businessName}</bdi>?
          </h1>
          <p className="tp-muted">
            כדי שהביקורות יהיו אמינות, רק לקוחות אמיתיים כותבים אותן. התחברו או הירשמו, ונחזור לכאן.
          </p>
          <SignInButtons returnTo="/r" />
        </div>
      </main>
    );
  }

  return (
    <TermsGate>
      <ReviewForm token={token} preview={preview.data} onUsed={onUsed} />
    </TermsGate>
  );
}

function ReviewForm({ token, preview, onUsed }: { token: string; preview: Preview; onUsed: () => void }) {
  const api = useApi();
  const me = useMe();
  const queryClient = useQueryClient();
  const askName = needsName(me.data?.displayName);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  // An account with a verified phone (phone sign-in) is matched by it on the server; the box shows only if the link
  // was sent to another number, so the customer can type the one it went to. Never where a verified phone is required.
  const [otherPhone, setOtherPhone] = useState(false);
  const verifiedOnly = preview.needsPhone && preview.needsVerifiedPhone;
  const askPhone = preview.needsPhone && !verifiedOnly && (!me.data?.phoneVerified || otherPhone);
  const [verifyPhone, setVerifyPhone] = useState(false);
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
          params: await turnstileParams(),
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
      if (hasCode(error, "review_request.phone_unverified")) {
        setVerifyPhone(true);
        return;
      }
      if (verifiedOnly) return;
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

  if (write.isSuccess) return <Done title="הביקורת פורסמה" slug={write.data.businessSlug} />;
  if (hasCode(write.error, "review_request.used")) return <Done title="כבר נכתבה ביקורת בקישור הזה" />;
  if (verifiedOnly && me.isPending) {
    return (
      <main className="tp-page tp-page--center" aria-busy="true">
        <span className="tp-sr-only">טוענים את החשבון…</span>
        <Skeleton height={260} />
      </main>
    );
  }
  if (verifiedOnly && (verifyPhone || (me.data && !me.data.phoneVerified))) {
    return (
      <VerifyPhoneStep
        businessName={preview.businessName}
        onVerified={() => {
          setVerifyPhone(false);
          write.reset();
        }}
      />
    );
  }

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
          איך הייתה העבודה עם <bdi>{preview.businessName}</bdi>?
        </h1>
        <p className="tp-muted">
          הביקורת מתפרסמת בדף העסק עם השם הפרטי שלכם והאות הראשונה של שם המשפחה. העסק יכול להגיב פעם אחת, אבל לא לערוך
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
            דרגו את ארבעת הנושאים.
          </Banner>
        )}

        <Field label="מה כדאי לדעת?" help="לא חובה. עד 2000 תווים, בלי פרטים אישיים.">
          <Textarea value={text} onChange={(event) => setText(event.target.value)} maxLength={2000} rows={5} />
        </Field>

        {askName && (
          <Field label="השם שלכם" help="בביקורת יופיעו השם הפרטי והאות הראשונה של שם המשפחה" error={nameError} required>
            <Input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" maxLength={100} />
          </Field>
        )}

        {askPhone && (
          <Field
            label="מספר הטלפון שלכם"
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

        {verifiedOnly && hasCode(write.error, "review_request.phone_mismatch") && (
          <Banner tone="danger" icon="info">
            הקישור נשלח למספר אחר מזה שמאומת בחשבון שלכם. רק מי שקיבל את הקישור לטלפון שלו יכול לכתוב את הביקורת. אם
            הקישור נשלח למספר אחר שלכם, התחברו עם אותו מספר.
          </Banner>
        )}

        {write.isError && !hasCode(write.error, "review_request.phone_mismatch", "phone.invalid") && (
          <Banner tone="danger" icon="info">
            {reviewError(write.error)}
          </Banner>
        )}

        <p className="tp-caption tp-muted">
          הביקורת מתפרסמת עם השם הפרטי והאות הראשונה של שם המשפחה. הטלפון לא מתפרסם.{" "}
          <a href="/how-it-works#reviews">מי יכול לכתוב ביקורת</a>
        </p>
        <Button type="submit" block loading={write.isPending}>
          פרסום הביקורת
        </Button>
      </form>
    </main>
  );
}

/**
 * Rule R-4's step for an account without a verified phone: the phone sign-in screen, pointed at `/me/phone`, so the
 * phone joins this account; then the review form opens again with the same link.
 */
function VerifyPhoneStep({ businessName, onVerified }: { businessName: string; onVerified: () => void }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const linkPhone = useMemo<PhoneSignInApi<unknown>>(
    () => ({
      start: (phone, token) =>
        phoneCall(
          api.POST("/api/v1/me/phone", {
            body: { phone },
            params: { header: { "X-Turnstile-Token": token || undefined } },
          }),
        ) as Promise<PhoneChallenge>,
      verify: (challengeId, code) => phoneCall(api.POST("/api/v1/me/phone/verify", { body: { challengeId, code } })),
    }),
    [api],
  );
  return (
    <PhoneSignInScreen
      api={linkPhone}
      title="אימות הטלפון"
      subtitle={
        <>
          כדי שהביקורות יהיו אמינות, רק מי שקיבל את הקישור לטלפון שלו כותב אותן. כתבו את המספר שאליו{" "}
          <bdi>{businessName}</bdi> שלח את הקישור, ונשלח אליו קוד אימות.
        </>
      }
      submitLabel="אימות"
      onSignedIn={() => {
        void queryClient.invalidateQueries({ queryKey: meKey }).then(onVerified);
      }}
    />
  );
}

/** A `/me/phone` call whose Problem becomes the phone screen's error, so it speaks the same sentences. */
async function phoneCall<T>(request: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  try {
    return await unwrap(request);
  } catch (error) {
    throw error instanceof ProMarketApiError
      ? phoneSignInError(error.code, error.retryAfterSeconds)
      : phoneSignInError(null);
  }
}

function reviewError(error: unknown): string {
  if (hasCode(error, "review.too_soon")) return "כבר נכתבה ביקורת על העסק הזה ב־90 הימים האחרונים.";
  if (hasCode(error, "review.name_required")) return "כתבו את השם שלכם, כדי שהביקורת תפורסם בשמכם.";
  if (hasCode(error, "review.own_business")) return "אי אפשר לכתוב ביקורת על עסק שאתם חלק מהצוות שלו.";
  if (hasCode(error, "review_request.wrong_account"))
    return "הקישור הזה שייך לחשבון אחר. התחברו עם החשבון שממנו פניתם לעסק.";
  if (hasCode(error, "review_request.expired")) return "פג התוקף של הקישור. בקשו מהעסק קישור חדש.";
  if (hasCode(error, "review_request.unavailable")) return "אי אפשר לכתוב ביקורות כרגע. נסו שוב מאוחר יותר.";
  return errorMessage(error, "לא הצלחנו לפרסם את הביקורת. נסו שוב.");
}

function Done({ title, slug }: { title: string; slug?: string }) {
  return (
    <main className="tp-page tp-page--center">
      <div className="tp-card tp-stack">
        <h1>{title}</h1>
        {slug ? (
          <ButtonLink to={`/p/${slug}`} block>
            לדף העסק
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

function BadLink({ message = "הקישור לא תקין. בקשו מהעסק קישור חדש." }: { message?: string }) {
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
