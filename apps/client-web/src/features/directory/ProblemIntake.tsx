import { Suspense, lazy, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Banner, Button, Chip, Field, Skeleton, Textarea, cx } from "../../shared/design-system";
import { PhotoPicker } from "../inquiries/ChatPhotos";
import { urgencyLabels } from "../inquiries/inquiries";
import { useCities, useTrades } from "./directory";
import { problemExamples, readProblem, safetyAdvice, type IntakeAnswer } from "./intake";
import styles from "./intake.module.css";

const IntakeMatches = lazy(() => import("./IntakeMatches").then((module) => ({ default: module.IntakeMatches })));

/** Photos the customer adds here travel to the contact form, which takes up to five (docs/56 section 1.2). */
const maxPhotos = 5;
const cityKey = "promarket.home-city";

/** Who to ask for, by trade slug; another trade reads by its own name. */
const tradeAsk: Record<string, string> = {
  "mizug-avir": "טכנאי מיזוג אוויר",
  instalator: "אינסטלטור",
  chashmal: "חשמלאי",
};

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
  const [answer, setAnswer] = useState<IntakeAnswer | null>(null);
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
      setError("תארו במשפט אחד מה קרה.");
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
          לא צריך לדעת איזה בעל מקצוע לחפש. כתבו, הקליטו או צלמו, ונציג בעלי מקצוע מתאימים ומדורגים, בלי עמלות.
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
              מקשיבים… דברו ולחצו שוב כשתסיימו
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
              מציאת בעל מקצוע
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
          <p className={styles.eyebrow}>כך הבנו</p>
          <h2 id={`${titleId}-result`} ref={resultHeading} tabIndex={-1} className={styles.resultTitle}>
            {trade ? `נשמע שצריך ${tradeAsk[trade.slug] ?? trade.name}` : "לא הצלחנו לזהות תחום. בחרו אחד:"}
          </h2>
          {answer.safety && (
            <Banner tone={answer.safety === "flood" ? "warning" : "danger"} icon="info">
              {safetyAdvice[answer.safety]}
            </Banner>
          )}

          <div className={styles.facts}>
            <Chip tone={answer.urgency === "today" ? "warning" : "neutral"}>{urgencyLabels[answer.urgency]}</Chip>
            <span className="tp-muted">ההערכה לפי המילים שכתבתם. בעל המקצוע יאשר אותה אחרי שיראה את הפנייה.</span>
          </div>

          <Choices
            label={trade ? "תחום אחר" : "תחום"}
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

          {trade && (
            <Suspense fallback={<Skeleton height={96} />}>
              <IntakeMatches answer={answer} trade={trade} city={city} files={files} />
            </Suspense>
          )}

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
