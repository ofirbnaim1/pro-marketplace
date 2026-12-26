import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { Banner, Button, ButtonLink, Chip, Field, Icon, Skeleton, Textarea, cx } from "../../shared/design-system";
import { PhotoPicker } from "../inquiries/ChatPhotos";
import { keepPhotos, saveDraft, urgencyLabels } from "../inquiries/inquiries";
import { Stars } from "../reviews/Stars";
import {
  priceFromText,
  responseText,
  searchPath,
  useCities,
  useDirectory,
  useTrades,
  type City,
  type DirectoryEntry,
  type Trade,
} from "./directory";
import { problemExamples, readProblem, safetyAdvice, type ProblemReading } from "./intake";
import styles from "./intake.module.css";

/** Photos the customer adds here travel to the contact form, which takes up to five (docs/56 section 1.2). */
const maxPhotos = 5;
const cityKey = "promarket.home-city";

/** Who to ask for, by trade slug; another trade reads by its own name. */
const tradeAsk: Record<string, string> = {
  "mizug-avir": "טכנאי מיזוג אוויר",
  instalator: "אינסטלטור",
  chashmal: "חשמלאי",
};

interface Answer extends ProblemReading {
  text: string;
}

/**
 * "What happened?" (direction A of the 2026-12 design study): the customer describes the problem in words, by voice or
 * with photos, the app guesses the trade and the urgency (`readProblem`, free and on the device), and shows three
 * professionals with why each fits. Choosing one opens the contact form already filled with the description, the
 * urgency, the trade, the city and the photos, so nothing is typed twice.
 */
export function ProblemIntake({ headingLevel = 1 }: { headingLevel?: 1 | 2 }) {
  const trades = useTrades();
  const cities = useCities();
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [tradeSlug, setTradeSlug] = useState<string | null>(null);
  const [citySlug, setCitySlug] = useState(readCity);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const speech = useSpeech((heard) => setText((before) => (before.trim() ? `${before.trim()} ${heard}` : heard)));
  const Title = headingLevel === 1 ? "h1" : "h2";
  const titleId = useId();

  useEffect(() => {
    const heading = resultHeading.current;
    if (!answer || !heading) return;
    // Focus for screen readers, then bring the answer into view (it opens below the box, off screen on a phone).
    heading.focus({ preventScroll: true });
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? true;
    heading.scrollIntoView?.({ block: "start", behavior: still ? "auto" : "smooth" });
  }, [answer]);

  function read(problem: string) {
    if (problem.trim().length < 3) {
      setError("ספרו לנו במשפט אחד מה קרה.");
      return;
    }
    speech.stop();
    const reading = readProblem(problem);
    setError(null);
    setText(problem);
    setTradeSlug(reading.trade);
    setAnswer({ ...reading, text: problem.trim() });
  }

  function chooseCity(slug: string) {
    setCitySlug(slug);
    try {
      localStorage.setItem(cityKey, slug);
    } catch {
      // Storage can be off; the choice holds for this visit.
    }
  }

  const trade = trades.data?.items.find((t) => t.slug === tradeSlug) ?? null;
  const city = cities.data?.items.find((c) => c.slug === citySlug) ?? null;

  return (
    <div className={styles.stack}>
      <section className={cx("tp-band", styles.hero)} aria-labelledby={titleId}>
        <span className={cx("tp-blob tp-blob--pink", styles.blobPink)} aria-hidden="true" />
        <span className={cx("tp-blob", styles.blobYellow)} aria-hidden="true" />
        <p className={styles.area}>רעננה · כפר סבא · הוד השרון · הרצליה</p>
        <Title id={titleId} className={styles.title}>
          ספרו מה קרה בבית. <em>נמצא מי שיתקן.</em>
        </Title>
        <p className={styles.lead}>
          לא צריך לדעת איזה בעל מקצוע מחפשים. כתבו, הקליטו או צלמו, ונציג בעלי מקצוע מדורגים שמתאימים, בלי עמלות.
        </p>

        <form
          className={styles.composer}
          aria-label="מה קרה?"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            read(text);
          }}
        >
          <Field label="מה קרה?" error={error ?? undefined}>
            <Textarea
              value={text}
              rows={2}
              growTo={160}
              maxLength={1000}
              placeholder="למשל: המזגן בסלון מטפטף מים על הרצפה"
              onChange={(event) => setText(event.target.value)}
              className={styles.textarea}
            />
          </Field>
          {speech.listening && (
            <p className={styles.listening} role="status">
              <span className={styles.bars} aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
              </span>
              מקשיבים... דברו, ולחצו שוב כשסיימתם
            </p>
          )}
          <div className={styles.tools}>
            {speech.supported && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                icon="mic"
                aria-pressed={speech.listening}
                onClick={speech.listening ? speech.stop : speech.start}
              >
                {speech.listening ? "סיום הקלטה" : "הקלטה"}
              </Button>
            )}
            <PhotoPicker files={files} onChange={setFiles} max={maxPhotos} label="צילום" />
            <Button type="submit" variant="rose" className={styles.submit}>
              מצאו לי בעל מקצוע
            </Button>
          </div>
        </form>

        <div className={styles.examples}>
          <span>נסו:</span>
          {problemExamples.map((example) => (
            <button key={example} type="button" className={styles.example} onClick={() => read(example)}>
              {example}
            </button>
          ))}
        </div>
      </section>

      {answer && (
        <section className={styles.result} aria-labelledby={`${titleId}-result`}>
          <p className={styles.eyebrow}>הבנו ככה</p>
          <h2 id={`${titleId}-result`} ref={resultHeading} tabIndex={-1} className={styles.resultTitle}>
            {trade ? `נשמע שצריך ${tradeAsk[trade.slug] ?? trade.name}` : "לא בטוחים איזה תחום. בחרו אחד:"}
          </h2>
          {answer.safety && (
            <Banner tone={answer.safety === "flood" ? "warning" : "danger"} icon="info">
              {safetyAdvice[answer.safety]}
            </Banner>
          )}

          <div className={styles.facts}>
            <Chip tone={answer.urgency === "today" ? "warning" : "neutral"}>{urgencyLabels[answer.urgency]}</Chip>
            <span className="tp-muted">ההערכה לפי המילים שכתבתם. בעל המקצוע יאשר אחרי שיראה.</span>
          </div>

          <Choices
            label={trade ? "תחום אחר?" : "תחום"}
            items={(trades.data?.items ?? []).map((t) => ({ slug: t.slug, name: t.name }))}
            selected={tradeSlug ?? ""}
            onChoose={setTradeSlug}
          />
          <Choices
            label="איפה?"
            items={[
              { slug: "", name: "כל השרון" },
              ...(cities.data?.items ?? []).map((c) => ({ slug: c.slug, name: c.name })),
            ]}
            selected={citySlug}
            onChoose={chooseCity}
          />

          {trade && <Matches answer={answer} trade={trade} city={city} files={files} />}

          <div className={styles.again}>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setAnswer(null);
                setText("");
                setFiles([]);
              }}
            >
              לתאר בעיה אחרת
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}

/** A row of pressable choices (trade, city); one is pressed. */
function Choices({
  label,
  items,
  selected,
  onChoose,
}: {
  label: string;
  items: { slug: string; name: string }[];
  selected: string;
  onChoose: (slug: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className={styles.choices} role="group" aria-label={label}>
      <span className={styles.choicesLabel} aria-hidden="true">
        {label}
      </span>
      {items.map((item) => (
        <button
          key={item.slug || "all"}
          type="button"
          className={styles.choice}
          aria-pressed={item.slug === selected}
          onClick={() => onChoose(item.slug)}
        >
          {item.name}
        </button>
      ))}
    </div>
  );
}

/** The first three professionals of the ranked directory for the trade and city, with why each fits. */
function Matches({ answer, trade, city, files }: { answer: Answer; trade: Trade; city: City | null; files: File[] }) {
  const navigate = useNavigate();
  const directory = useDirectory({ trade: trade.slug, city: city?.slug ?? "", q: "", minRating: null });
  const items = directory.data?.pages[0]?.items.slice(0, 3) ?? [];
  const where = city ? `ב${city.name}` : "בשרון";
  const all = searchPath({ trade: trade.slug, city: city?.slug ?? "", q: "", minRating: null });

  function contact(entry: DirectoryEntry) {
    saveDraft(entry.slug, {
      tradeId: trade.id,
      cityId: city?.id,
      description: answer.text,
      urgency: answer.urgency,
    });
    keepPhotos(entry.slug, files);
    void navigate(`/p/${entry.slug}/contact`);
  }

  if (directory.isPending) {
    return (
      <div className={styles.pros} aria-busy="true">
        <Skeleton height={96} />
        <Skeleton height={96} />
      </div>
    );
  }
  if (directory.isError) {
    return (
      <Banner tone="warning" icon="info">
        בעלי המקצוע לא נטענו. נסו שוב, או <Link to={all}>עברו לחיפוש המלא</Link>.
      </Banner>
    );
  }
  if (items.length === 0) {
    return (
      <p className={styles.none}>
        עדיין אין בעלי מקצוע ב{trade.name} {where}.{" "}
        {city && <Link to={searchPath({ trade: trade.slug, city: "", q: "", minRating: null })}>לכל השרון</Link>}
      </p>
    );
  }

  return (
    <>
      <ul className={styles.pros} aria-label={`בעלי מקצוע ב${trade.name} ${where}`}>
        {items.map((entry) => (
          <li key={entry.slug} className={styles.pro}>
            <span className={styles.avatar} aria-hidden="true">
              {entry.coverUrl ? <img src={entry.coverUrl} alt="" loading="lazy" /> : entry.displayName.charAt(0)}
            </span>
            <div className={styles.proBody}>
              <h3 className={styles.proName}>
                <Link to={`/p/${entry.slug}`}>
                  <bdi>{entry.displayName}</bdi>
                </Link>
              </h3>
              {entry.ratingAverage !== null && entry.ratingCount > 0 && (
                <p className={styles.proRating}>
                  <Stars score={entry.ratingAverage} size="sm" />
                  <span>{entry.ratingAverage.toFixed(1)}</span>
                </p>
              )}
              <p className={styles.why}>
                <strong>למה כדאי: </strong>
                {whyThisPro(entry, city)}
              </p>
            </div>
            <Button type="button" size="sm" onClick={() => contact(entry)} aria-label={`פנייה ל${entry.displayName}`}>
              פנייה
            </Button>
          </li>
        ))}
      </ul>
      <p className={styles.handoff}>
        <Icon name="check" />
        בטופס הפנייה כבר יחכו התיאור{files.length > 0 ? ", התמונות" : ""} והדחיפות. אתם רק שולחים.
      </p>
      <ButtonLink to={all} variant="secondary" size="sm" className={styles.allLink}>
        לכל בעלי המקצוע ב{trade.name} {where}
      </ButtonLink>
    </>
  );
}

/** Up to two reasons, from the business's public facts, most telling first. */
export function whyThisPro(entry: DirectoryEntry, city: City | null): string {
  const reasons: string[] = [];
  if (entry.responseMinutes !== null && entry.responseMinutes <= 120)
    reasons.push(responseText(entry.responseMinutes)!);
  if (entry.ratingAverage !== null && entry.ratingCount > 0) {
    reasons.push(
      `דירוג ${entry.ratingAverage.toFixed(1)} מ־${entry.ratingCount === 1 ? "ביקורת אחת" : `${entry.ratingCount} ביקורות`}`,
    );
  }
  if (entry.verified) reasons.push("עסק מאומת");
  if (city && entry.cities.some((c) => c.id === city.id)) reasons.push(`עובד ב${city.name}`);
  const price = priceFromText(entry.priceFromIls);
  if (price) reasons.push(price);
  return reasons.length > 0 ? reasons.slice(0, 2).join(" · ") : "מופיע ראשון בדירוג שלנו לתחום";
}

function readCity(): string {
  try {
    return localStorage.getItem(cityKey) ?? "";
  } catch {
    return "";
  }
}

// Speech to text in the browser (Chrome, Edge, Safari): free, no server. Hidden where the browser has none.
interface RecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  onresult: ((event: { resultIndex: number; results: ArrayLike<RecognitionResult> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}
type RecognitionConstructor = new () => Recognition;

function recognitionConstructor(): RecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function useSpeech(onFinal: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const recognition = useRef<Recognition | null>(null);
  const supported = recognitionConstructor() !== null;
  const latest = useRef(onFinal);
  useEffect(() => {
    latest.current = onFinal;
  });

  useEffect(() => () => recognition.current?.stop(), []);

  const start = () => {
    const Ctor = recognitionConstructor();
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = "he-IL";
    r.interimResults = false;
    r.continuous = true;
    r.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result?.isFinal) latest.current(result[0].transcript.trim());
      }
    };
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    recognition.current = r;
    r.start();
    setListening(true);
  };
  const stop = () => {
    recognition.current?.stop();
    setListening(false);
  };
  return { supported, listening, start, stop };
}
