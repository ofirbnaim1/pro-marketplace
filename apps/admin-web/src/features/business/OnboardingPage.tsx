import { Link, useNavigate, useSearchParams } from "react-router";
import { errorMessage } from "../../api/errors";
import {
  Banner,
  Button,
  ButtonLink,
  Card,
  Chip,
  EmptyState,
  Icon,
  ProgressBar,
  Skeleton,
  cx,
  PageHeader,
} from "../../shared/design-system";
import { useStudio } from "../console/studio";
import styles from "./business.module.css";
import { onboardingSteps, useBusinessPage, useVerification, type OnboardingStep, type StepKey } from "./businessPage";
import { AreasSection, DetailsSection, ListingStatus, PicturesSection, PricesSection } from "./sections";

/**
 * `/o/:slug/start` (docs/51 journey 2.2, task M-2 console): the new professional's first run, one step at a time —
 * details, trades and cities, prices, pictures, verification, publish. Each step is the editor's own section, so what
 * is saved here is the business page; `?step=` opens a step (the dashboard's checklist links to it). Nothing is a
 * gate: a step can be skipped and finished later on the business page.
 */
export function OnboardingPage() {
  const studio = useStudio();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const page = useBusinessPage();
  const verification = useVerification();

  if (!studio.can("marketplace.page.edit")) {
    return (
      <EmptyState title="רק בעלי העסק מקימים את דף העסק" titleAs="h1" icon="shield">
        בקשו מבעלי העסק להשלים את ההקמה.
      </EmptyState>
    );
  }

  const header = (
    <>
      <PageHeader
        back={`/o/${studio.slug}/today`}
        eyebrow={<bdi>{studio.displayName}</bdi>}
        title="הקמת העסק ב־ProMarket"
      />
      <p className="tp-caption tp-muted">
        לפני שמתחילים, כדאי לקרוא את <Link to={`/o/${studio.slug}/rules`}>הכללים שלכם</Link>: איך דף העסק מופיע, מענה
        לפניות, ביקורות ותשלום.
      </p>
    </>
  );

  if (page.isError) {
    return (
      <>
        {header}
        <Banner tone="danger" icon="info">
          {errorMessage(page.error, "לא הצלחנו לטעון את דף העסק. נסו שוב.")}
        </Banner>
      </>
    );
  }
  if (!page.data) {
    return (
      <>
        {header}
        <Skeleton height={360} />
      </>
    );
  }

  const data = page.data;
  const steps = onboardingSteps(data, verification.data);
  const requested = params.get("step") as StepKey | null;
  const firstOpen = steps.find((step) => !step.done && !step.waiting) ?? steps[steps.length - 1]!;
  const current = steps.find((step) => step.key === requested) ?? firstOpen;
  const index = steps.indexOf(current);
  const doneCount = steps.filter((step) => step.done).length;

  const go = (key: StepKey) => setParams({ step: key });
  const next = () => {
    const following = steps[index + 1];
    if (following) go(following.key);
    else void navigate(`/o/${studio.slug}/business`);
  };

  return (
    <>
      {header}
      <div className={styles.onboarding}>
        <Card as="section" aria-labelledby="onboarding-steps" className="tp-stack">
          <h2 id="onboarding-steps">השלבים</h2>
          <p className="tp-caption">
            {doneCount} מתוך {steps.length} הושלמו
          </p>
          <ProgressBar value={doneCount} max={steps.length} label="ההתקדמות בהקמת העסק" tone="sage" />
          <ol className={styles.steps}>
            {steps.map((step, position) => (
              <li key={step.key} className={styles.step}>
                <button
                  type="button"
                  className={styles.stepButton}
                  aria-current={step.key === current.key ? "step" : undefined}
                  onClick={() => go(step.key)}
                >
                  <span
                    className={cx(
                      "tp-steps__dot",
                      step.done && "tp-steps__dot--done",
                      step.key === current.key && !step.done && "tp-steps__dot--current",
                    )}
                    aria-hidden="true"
                  >
                    {step.done ? <Icon name="check" /> : position + 1}
                  </span>
                  <span className="tp-stack" style={{ gap: 2, minWidth: 0 }}>
                    <strong>{step.title}</strong>
                    <span className="tp-caption tp-muted">{step.hint}</span>
                  </span>
                </button>
                <StepChip step={step} />
              </li>
            ))}
          </ol>
        </Card>

        {/* Named "step N of M" plus the title: the step's own section inside carries the bare title (axe landmark-unique). */}
        <section aria-labelledby="onboarding-step onboarding-current" className="tp-stack">
          <div className="tp-stack" style={{ gap: 4 }}>
            <span className="tp-eyebrow" id="onboarding-step">
              שלב {index + 1} מתוך {steps.length}
            </span>
            <h2 id="onboarding-current">{current.title}</h2>
          </div>
          <CurrentStep step={current} page={data} onNext={next} />
          {current.key !== "publish" && (
            <div>
              <Button variant="ghost" onClick={next}>
                {current.optional ? "דילוג והשלמה אחר כך" : "לשלב הבא"}
              </Button>
            </div>
          )}
        </section>
      </div>
    </>
  );
}

function StepChip({ step }: { step: OnboardingStep }) {
  if (step.done) return <Chip tone="success">בוצע</Chip>;
  if (step.waiting) return <Chip tone="info">ממתין</Chip>;
  if (step.optional) return <Chip>לא חובה</Chip>;
  return null;
}

function CurrentStep({
  step,
  page,
  onNext,
}: {
  step: OnboardingStep;
  page: NonNullable<ReturnType<typeof useBusinessPage>["data"]>;
  onNext: () => void;
}) {
  const { slug } = useStudio();
  switch (step.key) {
    case "details":
      return <DetailsSection key={`${page.version}-${page.displayName}`} page={page} onSaved={onNext} bare />;
    case "areas":
      return <AreasSection page={page} onSaved={onNext} bare />;
    case "prices":
      return <PricesSection key={page.version} page={page} onSaved={onNext} bare />;
    case "pictures":
      return <PicturesSection onSaved={onNext} bare />;
    case "verification":
      return (
        <Card className="tp-stack">
          <p>
            לפני שהדף עולה לחיפוש, צוות ProMarket מוודא שהעסק רשום: מספר עוסק או ח.פ., ולתחום שדורש רישיון (כמו חשמל) גם
            מספר רישיון. המספרים נשמרים מוצפנים ולא מוצגים ללקוחות.
          </p>
          {step.done ? (
            <Banner tone="success" icon="check">
              העסק אומת.
            </Banner>
          ) : step.waiting ? (
            <Banner tone="info" icon="info">
              הפרטים נשלחו וממתינים לאימות, בדרך כלל תוך יומיים. אפשר להמשיך בינתיים.
            </Banner>
          ) : null}
          <div className="tp-row">
            {!step.done && (
              <ButtonLink to={`/o/${slug}/verification`} icon="shield">
                {step.waiting ? "למצב האימות" : "שליחת פרטים לאימות"}
              </ButtonLink>
            )}
            <Button variant="secondary" onClick={onNext}>
              המשך
            </Button>
          </div>
        </Card>
      );
    case "publish":
      return (
        <div className="tp-stack">
          <ListingStatus page={page} headingLevel={3} />
          <div className="tp-row">
            <ButtonLink to={`/o/${slug}/business`} icon="edit">
              לדף העסק המלא
            </ButtonLink>
            <ButtonLink to={`/o/${slug}/today`} variant="secondary">
              ללוח הבקרה
            </ButtonLink>
          </div>
        </div>
      );
  }
}
