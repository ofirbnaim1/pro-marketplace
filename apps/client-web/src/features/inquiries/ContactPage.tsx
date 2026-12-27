import { useQueryClient } from "@tanstack/react-query";
import { unwrap } from "@promarket/api-client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { meKey, meQuery, useMe } from "../../account/account";
import { useApi } from "../../api/ApiProvider";
import { hasCode } from "../../api/errors";
import { useAuth } from "../../auth/AuthProvider";
import { TermsGate } from "../legal/TermsGate";
import { useWhatsAppConsent, whatsAppConsentKey } from "../../account/whatsAppConsent";
import {
  Banner,
  Button,
  ButtonLink,
  Checkbox,
  EmptyState,
  Field,
  Icon,
  Input,
  Skeleton,
  Textarea,
  cx,
} from "../../shared/design-system";
import { needsName } from "../../shared/NameField";
import { isBusinessNotFound, isBusinessSlug, usePublicBusiness, type PublicBusiness } from "../business/publicBusiness";
import {
  clearDraft,
  inquiryError,
  keepPhotos,
  saveDraft,
  takeDraft,
  takePhotos,
  urgencyLabels,
  useCreateInquiry,
  useUploadInquiryPhoto,
  type InquiryUrgency,
} from "./inquiries";
import { PhotoPicker } from "./ChatPhotos";
import styles from "./inquiries.module.css";
import { focusFirstInvalid } from "../../shared/design-system/focus";

const urgencies: InquiryUrgency[] = ["today", "this_week", "flexible"];

/** Photos on the contact form (docs/56 section 1.2); the server's own limit comes back on the inquiry. */
const formPhotos = 5;

/**
 * The form's steps, one question each, like a booking app (owner, 2026-12-26 and 2026-12-27): what is needed, where,
 * when, then send. A tap on an answer moves on by itself; the bar on top shows each answer given so far.
 */
type Step = 1 | 2 | 3 | 4;
const steps: Step[] = [1, 2, 3, 4];
const stepNames: Record<Step, string> = { 1: "מה", 2: "איפה", 3: "מתי", 4: "שליחה" };
const stepTitles: Record<Step, string> = { 1: "מה קרה?", 2: "איפה?", 3: "מתי?", 4: "בדיקה ושליחה" };
const minDescription = 10;

/** "When?" as large rows, the soonest first, as a booking app offers its nearest slot. */
const whenOptions: Record<InquiryUrgency, { title: string; hint: string; short: string }> = {
  today: { title: "הכי מהר שאפשר", hint: "דחוף, היום", short: "היום" },
  this_week: { title: "השבוע", hint: "בימים הקרובים", short: "השבוע" },
  flexible: { title: "גמיש", hint: "מתי שנוח לעסק", short: "גמיש" },
};

/**
 * `/p/<slug>/contact` (docs/51 journey 2.1 steps 4 and 5, task M-5): a short form to the one business the customer chose
 * (P-2), one question per step. Anyone can fill it; signing in is asked for only on send, and what was typed waits in
 * this tab meanwhile. A draft that already holds the description and the city (from "what happened?" on the home, or
 * back from signing in) opens on the last step.
 */
export function ContactPage() {
  const { slug = "" } = useParams();
  const business = usePublicBusiness(isBusinessSlug(slug) ? slug : "");

  if (!isBusinessSlug(slug) || (business.isError && isBusinessNotFound(business.error))) {
    return (
      <main className="tp-page tp-page--center">
        <EmptyState
          icon="info"
          title="העסק לא נמצא"
          titleAs="h1"
          action={
            <ButtonLink to="/" variant="secondary">
              לדף הבית
            </ButtonLink>
          }
        >
          הקישור לא תקין, או שהעמוד של העסק לא פעיל כרגע.
        </EmptyState>
      </main>
    );
  }
  if (business.isError) {
    return (
      <main className={`tp-page ${styles.narrowPage}`}>
        <EmptyState
          icon="info"
          title="העמוד לא נטען"
          titleAs="h1"
          action={
            <Button variant="secondary" onClick={() => void business.refetch()}>
              נסו שוב
            </Button>
          }
        >
          בדקו שיש חיבור לאינטרנט ונסו שוב.
        </EmptyState>
      </main>
    );
  }
  if (!business.data) {
    return (
      <main className={`tp-page ${styles.narrowPage}`} aria-busy="true" aria-label="טוען את הטופס">
        <Skeleton height={36} width={220} />
        <Skeleton height={240} />
      </main>
    );
  }
  // Signed in and not yet accepted: the terms first (task LEGAL-1); the typed draft waits in this tab.
  return (
    <TermsGate>
      <ContactForm business={business.data} />
    </TermsGate>
  );
}

function ContactForm({ business }: { business: PublicBusiness }) {
  const { isSignedIn } = useAuth();
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const create = useCreateInquiry();
  const uploadPhoto = useUploadInquiryPhoto();
  const slug = business.slug;
  // The business must see who wrote, never an anonymous "customer": an account without a name (phone sign-in that
  // skipped it) gives one here before the first inquiry.
  const me = useMe();
  const askName = isSignedIn && Boolean(me.data) && needsName(me.data?.displayName);
  const [name, setName] = useState("");
  // WhatsApp updates (docs/56 section 2.1, M-7): offered to an account with a verified phone that has not opted in,
  // only where the environment sends WhatsApp. Never ticked in advance: the opt-in must be the person's own act.
  const whatsApp = useWhatsAppConsent(isSignedIn && Boolean(me.data?.phoneVerified));
  const offerWhatsApp = Boolean(whatsApp.data?.available && whatsApp.data.phoneVerified && !whatsApp.data.granted);
  const [whatsAppOptIn, setWhatsAppOptIn] = useState(false);

  // Back from signing in: the form as it was (read once, when the form first shows).
  const [draft] = useState(() => takeDraft(slug));
  const [tradeId, setTradeId] = useState(
    draft?.tradeId && business.trades.some((t) => t.id === draft.tradeId)
      ? draft.tradeId
      : (business.trades[0]?.id ?? ""),
  );
  const [cityId, setCityId] = useState(
    draft?.cityId && business.cities.some((c) => c.id === draft.cityId)
      ? draft.cityId
      : business.cities.length === 1
        ? business.cities[0]!.id
        : "",
  );
  const [description, setDescription] = useState(draft?.description ?? "");
  // No answer is chosen for the customer: "when?" waits for a tap, unless the home's "what happened?" already read it.
  const [urgency, setUrgency] = useState<InquiryUrgency | null>(draft?.urgency ?? null);
  const [tradePicked, setTradePicked] = useState(
    business.trades.length <= 1 || Boolean(draft?.tradeId && business.trades.some((t) => t.id === draft.tradeId)),
  );
  const [preferredTime, setPreferredTime] = useState(draft?.preferredTime ?? "");
  const [neighbourhood, setNeighbourhood] = useState(draft?.neighbourhood ?? "");
  const [files, setFiles] = useState<File[]>(() => takePhotos(slug));
  const [sending, setSending] = useState(false);
  const [errors, setErrors] = useState<{ description?: string; name?: string }>({});
  // Each step is done once it holds an answer; "where?" is asked only when there is a choice to make.
  const askCity = business.cities.length > 1;
  const askTrade = business.trades.length > 1;
  const askWhere = askCity || askTrade;
  const done = (n: Step) =>
    n === 1
      ? description.trim().length >= minDescription
      : n === 2
        ? Boolean(cityId) && tradePicked
        : n === 3
          ? urgency !== null
          : false;
  // The next step still without an answer (the last step once all hold one): going back to change one answer and
  // tapping a new one returns straight to sending.
  const openAfter = (from: number): Step => steps.find((n) => n > from && !done(n)) ?? 4;
  const [step, setStep] = useState<Step>(() => openAfter(0));
  // A new step moves focus to its heading, so a screen reader hears where it is; not on the first render.
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const firstStep = useRef(true);
  useEffect(() => {
    if (firstStep.current) {
      firstStep.current = false;
      return;
    }
    stepHeading.current?.focus();
  }, [step]);

  const descriptionError = () =>
    description.trim().length < minDescription ? "תארו את העבודה בכמה מילים (לפחות 10 תווים)." : undefined;
  const next = (event: FormEvent) => {
    event.preventDefault();
    if (step === 1) {
      const description = descriptionError();
      setErrors({ description });
      if (description) return focusFirstInvalid(event.currentTarget as HTMLElement);
    }
    setStep(openAfter(step));
  };
  // The answer is set in the same tick as the move, so the next step is worked out from the new answer.
  const pickCity = (value: string) => {
    setCityId(value);
    if (tradePicked) setStep(urgency === null ? 3 : 4);
  };
  const pickTrade = (value: string) => {
    setTradeId(value);
    setTradePicked(true);
    if (!askCity && cityId) setStep(urgency === null ? 3 : 4);
  };
  const pickWhen = (value: InquiryUrgency) => {
    setUrgency(value);
    setStep(4);
  };
  const back = () => setStep(step === 3 && !askWhere ? 1 : ((step - 1) as Step));
  const [failure, setFailure] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setFailure(null);
    setDuplicate(false);
    const found: typeof errors = {};
    found.description = descriptionError();
    if (askName && !name.trim()) found.name = "כתבו את השם שלכם, כדי שהעסק יידע למי לענות.";
    setErrors(found);
    if (found.description) return setStep(1);
    if (!cityId) return setStep(2);
    if (!urgency) return setStep(3);
    if (found.name) {
      focusFirstInvalid(event.currentTarget as HTMLElement);
      return;
    }

    const draft = {
      businessSlug: slug,
      tradeId,
      cityId,
      description: description.trim(),
      urgency,
      preferredTime: preferredTime.trim() || null,
      neighbourhood: neighbourhood.trim() || null,
    };
    if (!isSignedIn) {
      saveDraft(slug, draft);
      keepPhotos(slug, files);
      void navigate(`/login?returnTo=${encodeURIComponent(`/p/${slug}/contact`)}`);
      return;
    }
    try {
      // The first visit after signing up creates the account (POST /session) before anything else.
      const account = await queryClient.fetchQuery(meQuery(api));
      if (needsName(account.displayName)) {
        if (!name.trim()) {
          setErrors({ name: "כתבו את השם שלכם, כדי שהעסק יידע למי לענות." });
          return;
        }
        const named = await unwrap(api.PATCH("/api/v1/me", { body: { displayName: name.trim() } }));
        queryClient.setQueryData(meKey, named);
      }
      setSending(true);
      const inquiry = await create.mutateAsync(
        offerWhatsApp && whatsAppOptIn ? { ...draft, whatsAppOptIn: true } : draft,
      );
      if (offerWhatsApp && whatsAppOptIn) void queryClient.invalidateQueries({ queryKey: whatsAppConsentKey });
      clearDraft(slug);
      // The photos follow the inquiry into its chat; if they fail, the inquiry is sent and the chat says so.
      let photoFailure: string | undefined;
      if (files.length > 0) {
        try {
          const mediaIds: string[] = [];
          for (const file of files) mediaIds.push(await uploadPhoto(inquiry.id, file));
          await unwrap(
            api.POST("/api/v1/me/inquiries/{inquiryId}/messages", {
              params: { path: { inquiryId: inquiry.id } },
              body: { body: null, mediaIds },
            }),
          );
        } catch (error) {
          photoFailure = `הפנייה נשלחה, אבל התמונות לא הועלו. ${inquiryError(error, "אפשר לצרף אותן כאן בצ׳אט.")}`;
        }
      }
      void navigate(`/me/inquiries/${inquiry.id}`, { replace: true, state: photoFailure ? { photoFailure } : null });
    } catch (error) {
      setFailure(inquiryError(error));
      setDuplicate(hasCode(error, "inquiry.business_limit"));
    } finally {
      setSending(false);
    }
  };

  const tradeName = business.trades.find((t) => t.id === tradeId)?.name ?? "";
  const cityName = business.cities.find((c) => c.id === cityId)?.name ?? "";
  // What the bar shows for an answered step, as a booking app shows the service and the time picked so far.
  const stepValue = (n: Step) =>
    n === 1 ? firstWords(description) : n === 2 ? cityName : n === 3 && urgency ? whenOptions[urgency].short : "";

  return (
    <main className={`tp-page ${styles.narrowPage}`}>
      <header className={styles.formHead}>
        <span className="tp-eyebrow">פנייה לבעל מקצוע</span>
        <h1 className={styles.title}>
          <bdi>{business.displayName}</bdi>
        </h1>
        <p className="tp-muted">הפנייה נשלחת רק לעסק הזה. התשובה תופיע כאן, בשיחה.</p>
      </header>

      <form
        className={`tp-card ${styles.form}`}
        onSubmit={(event) => (step === 4 ? void submit(event) : next(event))}
        noValidate
        aria-labelledby="contact-step-title"
      >
        <ol className={styles.stepper} aria-label="שלבי הפנייה">
          {steps.map((n) => {
            const answered = n !== step && done(n);
            const value = answered ? stepValue(n) : "";
            // A step with an answer goes back to it; "where?" only when there is something to choose there.
            const canOpen = answered && (n !== 2 || askWhere);
            const inner = (
              <>
                <span className={styles.stepMark} aria-hidden="true">
                  {answered ? <Icon name="check" width={14} height={14} /> : n}
                </span>
                <span className={styles.stepLabel}>{value || stepNames[n]}</span>
              </>
            );
            return (
              <li
                key={n}
                className={cx(styles.stepItem, n === step && styles.stepItemCurrent, answered && styles.stepItemDone)}
                aria-current={n === step ? "step" : undefined}
              >
                {canOpen ? (
                  <button
                    type="button"
                    className={styles.stepButton}
                    onClick={() => setStep(n)}
                    aria-label={`עריכה: ${stepNames[n]}, ${value}`}
                  >
                    {inner}
                  </button>
                ) : (
                  <span className={styles.stepButton}>
                    {inner}
                    {value && <span className="tp-sr-only">: {value}</span>}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
        <h2 id="contact-step-title" ref={stepHeading} tabIndex={-1} className={styles.stepTitle}>
          {stepTitles[step]}
        </h2>

        {failure && (
          <Banner tone="danger" icon="info">
            {failure}
            {duplicate && (
              <>
                {" "}
                <Link to="/me/inquiries">הפניות שלי</Link>
              </>
            )}
          </Banner>
        )}

        {step === 1 && (
          <>
            <Field label="מה צריך לעשות?" required error={errors.description} help="למשל: המזגן בסלון מטפטף מים.">
              <Textarea
                rows={4}
                maxLength={1500}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </Field>
            <div className="tp-field">
              <span className="tp-field__label">תמונות (לא חובה)</span>
              <PhotoPicker files={files} onChange={setFiles} max={formPhotos} disabled={sending} label="צירוף תמונות" />
            </div>
          </>
        )}

        {step === 2 && (
          <>
            {askTrade && (
              <Choices
                label="סוג העבודה"
                options={business.trades.map((t) => ({ value: t.id, label: t.name }))}
                value={tradePicked ? tradeId : ""}
                onChange={pickTrade}
              />
            )}
            {askCity && (
              <Choices
                label="עיר"
                options={business.cities.map((c) => ({ value: c.id, label: c.name }))}
                value={cityId}
                onChange={pickCity}
              />
            )}
          </>
        )}

        {step === 3 && (
          <div className={styles.whenList} role="group" aria-labelledby="contact-step-title">
            {urgencies.map((value) => (
              <button
                key={value}
                type="button"
                className={cx(styles.when, value === "today" && styles.whenSoonest)}
                aria-pressed={value === urgency}
                onClick={() => pickWhen(value)}
              >
                <span className={styles.whenTitle}>{whenOptions[value].title}</span>
                <span className={styles.whenHint}>{whenOptions[value].hint}</span>
              </button>
            ))}
          </div>
        )}

        {step === 4 && (
          <>
            <div className={styles.review}>
              <p className={styles.reviewText}>{description.trim()}</p>
              <p className="tp-caption tp-muted">
                {[
                  askTrade ? tradeName : "",
                  cityName,
                  urgency ? urgencyLabels[urgency] : "",
                  files.length > 0 ? photosText(files.length) : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <details className={styles.more} open={Boolean(preferredTime || neighbourhood)}>
              <summary>עוד פרטים לעסק (לא חובה)</summary>
              <div className={styles.twoFields}>
                <Field label="מתי נוח?" help="למשל: בבקרים.">
                  <Input
                    maxLength={80}
                    value={preferredTime}
                    onChange={(event) => setPreferredTime(event.target.value)}
                  />
                </Field>
                <Field label="שכונה או רחוב">
                  <Input
                    maxLength={80}
                    value={neighbourhood}
                    onChange={(event) => setNeighbourhood(event.target.value)}
                  />
                </Field>
              </div>
            </details>
            {askName && (
              <Field label="השם שלכם" help="השם שיופיע אצל העסק" required error={errors.name}>
                <Input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  autoComplete="given-name"
                  maxLength={100}
                />
              </Field>
            )}
            {offerWhatsApp && (
              <div>
                <Checkbox
                  label="עדכונים על הפנייה בוואטסאפ"
                  aria-describedby="whatsapp-opt-in-hint"
                  checked={whatsAppOptIn}
                  onChange={(event) => setWhatsAppOptIn(event.target.checked)}
                />
                <p id="whatsapp-opt-in-hint" className="tp-caption tp-muted">
                  תשובות מבעלי מקצוע ובקשות לדירוג יגיעו גם בוואטסאפ למספר{" "}
                  <bdi className="tp-ltr">{whatsApp.data?.phone}</bdi>. אפשר להפסיק בכל רגע בהגדרות ההתראות או בתשובה
                  „הסר”.
                </p>
              </div>
            )}
            <p className="tp-caption tp-muted">
              עם שליחת הפנייה העסק יראה את השם ופרטי הקשר שלכם, כדי שיוכל לחזור אליכם. אף עסק אחר לא רואה אותם.{" "}
              <a href="/how-it-works#phone">איך זה עובד</a>
            </p>
          </>
        )}

        <div className={styles.actions}>
          {step === 4 ? (
            <Button type="submit" block loading={sending} disabled={create.isPending}>
              {isSignedIn ? "שליחת הפנייה" : "התחברות ושליחה"}
            </Button>
          ) : (
            // A tap on an answer moves on by itself; "continue" shows where there is typing, or an answer already given.
            (step === 1 || done(step)) && (
              <Button type="submit" block>
                המשך
              </Button>
            )
          )}
          {step === 1 ? (
            <ButtonLink to={`/p/${slug}`} variant="ghost" block>
              חזרה לעמוד העסק
            </ButtonLink>
          ) : (
            <Button type="button" variant="ghost" block onClick={back}>
              חזרה
            </Button>
          )}
        </div>
        {step === 4 && !isSignedIn && (
          <p className="tp-caption tp-muted">
            לפני השליחה צריך להתחבר בקוד לנייד. מה שכתבתם יישמר
            {files.length > 0 ? "; אם הדף ייטען מחדש, צרפו שוב את התמונות" : ""}.
          </p>
        )}
      </form>
    </main>
  );
}

/** The first words of the description, for the bar: enough to recognise it. */
const firstWords = (text: string) => {
  const words = text.trim().split(/\s+/);
  return words.length > 3 ? `${words.slice(0, 3).join(" ")}…` : words.join(" ");
};

const photosText = (count: number) => (count === 1 ? "תמונה אחת" : `${count} תמונות`);

/** One choice from a few, as large buttons (the trade, the city): quicker on a phone than a list. */
function Choices({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <fieldset className={cx("tp-field", styles.choices)}>
      <legend className="tp-field__label">{label}</legend>
      <div className={styles.choiceRow}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className={styles.choice}
            aria-pressed={option.value === value}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
