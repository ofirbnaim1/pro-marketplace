import { useEffect } from "react";
import { ButtonLink, Card, Icon, type IconName } from "../../shared/design-system";
import { DirectoryHeader } from "../directory/DirectoryHeader";
import { useCities, useTrades } from "../directory/directory";
import { shekels } from "../../shared/utilities/shekels";
import styles from "./pros.module.css";

/**
 * Where a professional signs up: the console's own start screen (phone sign-in, then onboarding). Null when the build
 * has no console address, and the page then shows no sign-up button rather than a dead one.
 */
export function consoleSignUpUrl(env: ImportMetaEnv = import.meta.env): string | null {
  const base = (env.VITE_CONSOLE_URL ?? "").trim().replace(/\/+$/, "");
  return /^https?:\/\/[^\s/]+/.test(base) ? `${base}/` : null;
}

const POINTS: { icon: IconName; title: string; text: string }[] = [
  {
    icon: "credit-card",
    title: "בלי עמלות",
    text: "מנוי חודשי קבוע. כל שקל שהלקוח משלם על העבודה נשאר אצלכם.",
  },
  {
    icon: "star",
    title: "ביקורות אמיתיות בלבד",
    text: "רק לקוח שפנה אליכם דרך ProMarket או שקיבל מכם קישור לביקורת יכול לכתוב ביקורת. אין ביקורות של מתחרים או של מי שלא עבד איתכם.",
  },
  {
    icon: "user",
    title: "פניות ישירות אליכם",
    text: "הלקוח כותב לכם מדף העסק, ואתם עונים לו בצ׳אט או בטלפון. בלי מתווך ובלי מכרז בין עשרה בעלי מקצוע.",
  },
];

const STEPS = [
  "נרשמים עם מספר הנייד, בלי סיסמה.",
  "בונים את דף העסק: תחומים, ערים, מחירון ותמונות של עבודות.",
  "מקבלים פניות, ואחרי כל עבודה שולחים ללקוח קישור לביקורת.",
];

const PLANS: { what: string; price: string; note?: string; featured?: boolean }[] = [
  { what: "30 הימים הראשונים", price: "חינם", note: "בלי התחייבות" },
  {
    what: "מחיר מייסדים",
    price: `${shekels(49)} לחודש`,
    note: "נעול לתמיד, ל־50 העסקים הראשונים בכל אזור",
    featured: true,
  },
  { what: "מחיר רגיל", price: `${shekels(69)} לחודש` },
];

const QUESTIONS: { q: string; a: string }[] = [
  {
    q: "יש התחייבות?",
    a: "לא. מבטלים בכל רגע מתוך האפליקציה, והמנוי נשאר פעיל עד סוף התקופה ששולמה.",
  },
  {
    q: "איך לקוחות מגיעים אליי?",
    a: "לכל תחום ועיר יש באתר דף משלו, כמו ״חשמלאי ברעננה״, שנבנה כדי להופיע בחיפוש בגוגל. אפשר גם לשתף את דף העסק ב־WhatsApp, בכרטיס ביקור או בקוד QR על הרכב.",
  },
  {
    q: "מי מחליט על המחיר שאני גובה?",
    a: "אתם. המחירון בדף העסק הוא שלכם, ו־ProMarket לא לוקחת אחוז מהעבודה ולא מתערבת בעסקה.",
  },
];

/**
 * The professionals' landing page, `/pros` (MKT-1, docs/61 section 3): the promise, how it works, the plans of docs/53
 * and the launch area, with one way in: the console's sign-up. The Pages worker pre-renders the same text
 * (`PROS_PAGE` in public/_worker.js) for search engines and link previews; keep the two in step.
 */
export function ProsPage() {
  const signUp = consoleSignUpUrl();
  const trades = useTrades();
  const cities = useCities();
  useEffect(() => {
    const before = document.title;
    document.title = "ProMarket לבעלי מקצוע: לקוחות מהאזור, בלי עמלות";
    return () => {
      document.title = before;
    };
  }, []);

  const tradeNames = trades.data?.items.map((t) => t.name) ?? [];
  const cityNames = cities.data?.items.map((c) => c.name) ?? [];

  const cta = signUp ? (
    <ButtonLink to={signUp} variant="primary" size="lg">
      מתחילים 30 יום בחינם
    </ButtonLink>
  ) : null;

  return (
    <div className={styles.shell}>
      <DirectoryHeader back="/" />
      <main className={`tp-page ${styles.page}`}>
        <header className={styles.hero}>
          <p className={styles.eyebrow}>לבעלי מקצוע</p>
          <h1 className={styles.title}>לקוחות מהאזור מוצאים אתכם. בלי עמלות.</h1>
          <p className={styles.lead}>
            לקוחות באזור מחפשים בעל מקצוע, מוצאים את דף העסק שלכם ופונים ישירות אליכם. אתם משלמים מנוי חודשי קבוע, ללא
            עמלה על העבודות.
          </p>
          {cta && <div className={styles.actions}>{cta}</div>}
        </header>

        <ul className={styles.points} aria-label="למה ProMarket">
          {POINTS.map((point) => (
            <Card as="li" key={point.title} tone="cream" className={styles.point}>
              <span className={styles.pointIcon} aria-hidden="true">
                <Icon name={point.icon} />
              </span>
              <h2 className={styles.pointTitle}>{point.title}</h2>
              <p className={styles.pointText}>{point.text}</p>
            </Card>
          ))}
        </ul>

        <section className={styles.section} aria-labelledby="pros-steps">
          <h2 id="pros-steps" className={styles.sectionTitle}>
            איך זה עובד
          </h2>
          <ol className={styles.steps}>
            {STEPS.map((step, index) => (
              <li key={step} className={styles.step}>
                <span className={styles.stepNumber} aria-hidden="true">
                  {index + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className={styles.section} aria-labelledby="pros-plans">
          <h2 id="pros-plans" className={styles.sectionTitle}>
            מחיר
          </h2>
          <ul className={styles.plans}>
            {PLANS.map((plan) => (
              <Card
                as="li"
                key={plan.what}
                tone={plan.featured ? "elevated" : "cream"}
                selected={plan.featured}
                className={styles.plan}
              >
                <span className={styles.planWhat}>{plan.what}</span>
                <span className={styles.planPrice}>{plan.price}</span>
                {plan.note && <span className={styles.planNote}>{plan.note}</span>}
              </Card>
            ))}
          </ul>
          <p className="tp-muted">המחירים כוללים מע״מ.</p>
        </section>

        {(tradeNames.length > 0 || cityNames.length > 0) && (
          <section className={styles.section} aria-labelledby="pros-area">
            <h2 id="pros-area" className={styles.sectionTitle}>
              איפה אנחנו פועלים
            </h2>
            {tradeNames.length > 0 && <p className={styles.areaLine}>תחומים: {tradeNames.join(", ")}</p>}
            {cityNames.length > 0 && <p className={styles.areaLine}>ערים: {cityNames.join(", ")}</p>}
          </section>
        )}

        <section className={styles.section} aria-labelledby="pros-questions">
          <h2 id="pros-questions" className={styles.sectionTitle}>
            שאלות נפוצות
          </h2>
          <dl className={styles.questions}>
            {QUESTIONS.map((item) => (
              <div key={item.q} className={styles.question}>
                <dt className={styles.questionTitle}>{item.q}</dt>
                <dd className={styles.answer}>{item.a}</dd>
              </div>
            ))}
          </dl>
        </section>

        {cta && <div className={styles.closing}>{cta}</div>}
      </main>
    </div>
  );
}
