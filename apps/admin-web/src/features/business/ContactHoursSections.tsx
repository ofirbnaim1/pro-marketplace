import { useId, useState, type FormEvent } from "react";
import { errorMessage } from "../../api/errors";
import {
  Banner,
  Button,
  Card,
  Field,
  IconButton,
  Input,
  Skeleton,
  TimeInput,
  Toggle,
  useToast,
} from "../../shared/design-system";
import styles from "./business.module.css";
import {
  MAX_RANGES,
  WEEKDAYS,
  fromField,
  toField,
  useBusinessContact,
  useBusinessHours,
  useSetBusinessContact,
  useSetBusinessHours,
  type BusinessContact,
  type BusinessHours,
} from "./contactHours";

/** A phone as an owner would type it: digits, spaces, dashes and a leading plus; the API checks it as Israeli. */
/** The stored E.164 number as an owner writes it: +972502345678 becomes 0502345678. */
const nationalPhone = (phone: string | null) => (phone?.startsWith("+972") ? `0${phone.slice(4)}` : (phone ?? ""));

const phoneShape = /^\+?[\d\s\-()]{7,20}$/;

// ------------------------------------------------------------------ Contact phone

function ContactForm({ contact }: { contact: BusinessContact }) {
  const toast = useToast();
  const headingId = useId();
  const save = useSetBusinessContact();
  const [phone, setPhone] = useState(nationalPhone(contact.phone));
  const [show, setShow] = useState(contact.showPhone);
  const [submitted, setSubmitted] = useState(false);

  const trimmed = phone.trim();
  const phoneError = trimmed !== "" && !phoneShape.test(trimmed) ? "מספר טלפון ישראלי, למשל 050-1234567" : null;
  const showError = show && trimmed === "" ? "כדי להציג את הכפתורים, הזינו מספר" : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (phoneError || showError) return;
    try {
      const saved = await save.mutateAsync({ phone: trimmed === "" ? null : trimmed, showPhone: show });
      setPhone(nationalPhone(saved.phone));
      toast.show({ tone: "success", icon: "check", message: "פרטי הקשר נשמרו" });
    } catch {
      // Shown below.
    }
  };

  return (
    <Card as="section" aria-labelledby={headingId}>
      <form className="tp-stack" onSubmit={(event) => void submit(event)} noValidate>
        <div className="tp-stack" style={{ gap: 4 }}>
          <h2 id={headingId}>טלפון ליצירת קשר</h2>
          <p className="tp-caption tp-muted">
            הטלפון של העסק, לא של הלקוחות. כשהמתג דלוק, בדף העסק יופיעו הכפתורים ״התקשרו״ ו־WhatsApp.
          </p>
        </div>
        <Field label="מספר הטלפון" error={submitted ? phoneError : undefined}>
          <Input
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            inputMode="tel"
            dir="ltr"
            autoComplete="tel"
            placeholder="050-1234567"
          />
        </Field>
        <Toggle label="הצגת הטלפון בדף העסק" checked={show} onChange={(event) => setShow(event.target.checked)} />
        {submitted && showError && <p className={styles.error}>{showError}</p>}
        <p className="tp-caption tp-muted">
          לחיצה על הכפתורים נספרת, אבל היא לא נחשבת פנייה: ההתחייבות לפניות לא תלויה בה.
        </p>
        {contact.phone && (
          <p className="tp-caption" data-testid="click-counts">
            ב־30 הימים האחרונים: {contact.last30Days.calls} לחיצות על התקשרו, {contact.last30Days.whatsApp} על WhatsApp
          </p>
        )}
        {save.error && (
          <Banner tone="danger" icon="info">
            {errorMessage(save.error, "לא הצלחנו לשמור. נסו שוב.")}
          </Banner>
        )}
        <div>
          <Button type="submit" loading={save.isPending}>
            שמירת פרטי הקשר
          </Button>
        </div>
      </form>
    </Card>
  );
}

export function ContactSection() {
  const contact = useBusinessContact();
  if (contact.isError) {
    return (
      <Card as="section" aria-label="טלפון ליצירת קשר">
        <Banner tone="danger" icon="info">
          {errorMessage(contact.error, "לא הצלחנו לטעון את פרטי הקשר. נסו שוב.")}
        </Banner>
      </Card>
    );
  }
  if (!contact.data) return <Skeleton height={220} />;
  // Keyed by what was saved: a save elsewhere resets the form to it.
  return <ContactForm key={`${contact.data.phone}|${contact.data.showPhone}`} contact={contact.data} />;
}

// ------------------------------------------------------------------ Opening hours

interface DraftRange {
  opens: string;
  closes: string;
}
type DraftWeek = DraftRange[][];

const draftOf = (hours: BusinessHours): DraftWeek =>
  WEEKDAYS.map((_, weekday) =>
    (hours.days.find((day) => day.weekday === weekday)?.ranges ?? []).map((range) => ({
      opens: range.opens,
      closes: toField(range.closes),
    })),
  );

/** One problem per range: both times typed, and the closing after the opening (00:00 closing is midnight). */
function rangeError(range: DraftRange): string | null {
  if (!range.opens || !range.closes) return "הזינו שעת פתיחה וסגירה";
  return fromField(range.closes) > range.opens ? null : "הסגירה אחרי הפתיחה";
}

function weekError(week: DraftWeek): string | null {
  for (const ranges of week) {
    for (const range of ranges) if (rangeError(range)) return "יש טווח שעות שלא מלא או לא תקין";
    for (let i = 1; i < ranges.length; i++) {
      if (fromField(ranges[i - 1]!.closes) > ranges[i]!.opens) return "טווחים באותו יום לא יכולים לחפוף";
    }
  }
  return null;
}

function HoursForm({ hours }: { hours: BusinessHours }) {
  const toast = useToast();
  const headingId = useId();
  const save = useSetBusinessHours();
  const [week, setWeek] = useState<DraftWeek>(() => draftOf(hours));
  const [emergency, setEmergency] = useState(hours.emergency);
  const [submitted, setSubmitted] = useState(false);

  const error = weekError(week);
  const setDay = (weekday: number, next: DraftRange[]) =>
    setWeek((all) => all.map((ranges, index) => (index === weekday ? next : ranges)));
  const updateRange = (weekday: number, index: number, patch: Partial<DraftRange>) =>
    setDay(
      weekday,
      week[weekday]!.map((range, i) => (i === index ? { ...range, ...patch } : range)),
    );

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (error) return;
    try {
      await save.mutateAsync({
        emergency,
        days: week.map((ranges, weekday) => ({
          weekday,
          ranges: ranges.map((range) => ({ opens: range.opens, closes: fromField(range.closes) })),
        })),
      });
      toast.show({ tone: "success", icon: "check", message: "שעות הפעילות נשמרו" });
    } catch {
      // Shown below.
    }
  };

  return (
    <Card as="section" aria-labelledby={headingId}>
      <form className="tp-stack" onSubmit={(event) => void submit(event)} noValidate>
        <div className="tp-stack" style={{ gap: 4 }}>
          <h2 id={headingId}>שעות פעילות</h2>
          <p className="tp-caption tp-muted">
            דף העסק מציג ״פתוח עכשיו״ לפי השעות שכאן, בשעון ישראל. יום בלי טווחים נחשב סגור. סגירה ב־00:00 היא חצות.
          </p>
        </div>
        <ul className={styles.hoursList} aria-label="שעות לפי יום">
          {WEEKDAYS.map((name, weekday) => {
            const ranges = week[weekday]!;
            return (
              <li key={name} className={styles.hoursDay} aria-label={name}>
                <span className={styles.hoursName}>{name}</span>
                <div className={styles.hoursRanges}>
                  {ranges.length === 0 && <span className="tp-muted">סגור</span>}
                  {ranges.map((range, index) => (
                    <div
                      key={index}
                      className={styles.hoursRange}
                      role="group"
                      aria-label={`${name}, טווח ${index + 1}`}
                    >
                      <TimeInput
                        aria-label={`${name}, פתיחה`}
                        value={range.opens || null}
                        onChange={(value) => updateRange(weekday, index, { opens: value ?? "" })}
                        step={30}
                        from="00:00"
                        to="23:30"
                      />
                      <span aria-hidden="true">–</span>
                      <TimeInput
                        aria-label={`${name}, סגירה`}
                        value={range.closes || null}
                        onChange={(value) => updateRange(weekday, index, { closes: value ?? "" })}
                        step={30}
                        from="00:00"
                        to="23:30"
                      />
                      <IconButton
                        icon="close"
                        label={`הסרת טווח ${index + 1} ב${name}`}
                        onClick={() =>
                          setDay(
                            weekday,
                            ranges.filter((_, i) => i !== index),
                          )
                        }
                      />
                    </div>
                  ))}
                  {ranges.length < MAX_RANGES && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      icon="plus"
                      aria-label={`הוספת טווח שעות ב${name}`}
                      onClick={() => setDay(weekday, [...ranges, { opens: "08:00", closes: "17:00" }])}
                    >
                      {ranges.length === 0 ? "הוספת שעות" : "טווח נוסף"}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        {submitted && error && <p className={styles.error}>{error}</p>}
        <Toggle label="שירות חירום 24/7" checked={emergency} onChange={(event) => setEmergency(event.target.checked)} />
        <p className="tp-caption tp-muted">
          מי שעונה לקריאות חירום בכל שעה מקבל תגית ״חירום 24/7״ ומופיע בסינון. התגית לא משנה את ״פתוח עכשיו״, שנקבע לפי
          השעות בלבד.
        </p>
        {save.error && (
          <Banner tone="danger" icon="info">
            {errorMessage(save.error, "לא הצלחנו לשמור. נסו שוב.")}
          </Banner>
        )}
        <div>
          <Button type="submit" loading={save.isPending}>
            שמירת שעות הפעילות
          </Button>
        </div>
      </form>
    </Card>
  );
}

export function HoursSection() {
  const hours = useBusinessHours();
  if (hours.isError) {
    return (
      <Card as="section" aria-label="שעות פעילות">
        <Banner tone="danger" icon="info">
          {errorMessage(hours.error, "לא הצלחנו לטעון את שעות הפעילות. נסו שוב.")}
        </Banner>
      </Card>
    );
  }
  if (!hours.data) return <Skeleton height={420} />;
  return <HoursForm key={JSON.stringify([hours.data.emergency, hours.data.days])} hours={hours.data} />;
}
