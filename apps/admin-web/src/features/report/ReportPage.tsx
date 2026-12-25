import { useState } from "react";
import {
  Banner,
  Button,
  ButtonLink,
  Card,
  EmptyState,
  Field,
  Icon,
  KpiTile,
  Select,
  Skeleton,
} from "../../shared/design-system";
import { errorMessage, hasCode } from "../../api/errors";
import { useStudio } from "../console/studio";
import {
  adviceFor,
  minutesChange,
  minutesText,
  monthKey,
  monthLabel,
  monthName,
  monthOptions,
  percentChange,
  pointsChange,
  scoreText,
  useBusinessReport,
  type BusinessReport,
} from "./report";
import styles from "./report.module.css";

/**
 * "דוח חודשי", `/o/:slug/report` (GROW-1, docs/51 "Monthly report"): the month's page views, contact starts,
 * inquiries, jobs won, reply time and reviews, each beside the month before, and a few plain words about what is
 * weak. The owner's; the plan's `report.monthly` entitlement opens it.
 */
export function ReportPage() {
  const studio = useStudio();
  const today = new Date();
  const thisMonth = monthKey(today);
  const [month, setMonth] = useState(thisMonth);
  const report = useBusinessReport(month);

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <span className="tp-eyebrow">{studio.displayName}</span>
          <h1 className={styles.title}>דוח חודשי</h1>
        </div>
        <Field label="חודש" className={styles.picker}>
          <Select value={month} onChange={(event) => setMonth(event.target.value)}>
            {monthOptions(today).map((key) => (
              <option key={key} value={key}>
                {monthLabel(key)}
              </option>
            ))}
          </Select>
        </Field>
      </header>

      {report.isPending && <ReportSkeleton />}
      {report.isError && <ReportError error={report.error} onRetry={() => void report.refetch()} />}
      {report.isSuccess && <ReportBody report={report.data} inProgress={month === thisMonth} slug={studio.slug} />}
    </div>
  );
}

function ReportSkeleton() {
  return (
    <div className="tp-kpis" role="status" aria-busy="true" aria-label="טוענים את הדוח">
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} height={104} />
      ))}
    </div>
  );
}

function ReportError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const studio = useStudio();
  if (hasCode(error, "entitlement.not_included")) {
    return (
      <EmptyState
        icon="bar-chart"
        title="הדוח החודשי לא כלול במסלול שלך"
        action={
          studio.can("billing.view") ? (
            <ButtonLink to={`/o/${studio.slug}/billing`} variant="secondary">
              למסלולים
            </ButtonLink>
          ) : undefined
        }
      >
        עוברים למסלול שכולל אותו כדי לראות כמה נכנסו לדף העסק, כמה פנו ומה אפשר לשפר.
      </EmptyState>
    );
  }
  return (
    <EmptyState
      icon="info"
      title="לא הצלחנו לטעון את הדוח"
      action={
        <Button variant="secondary" onClick={onRetry}>
          נסו שוב
        </Button>
      }
    >
      {errorMessage(error, "בדקו את החיבור לאינטרנט ונסו שוב.")}
    </EmptyState>
  );
}

function ReportBody({ report, inProgress, slug }: { report: BusinessReport; inProgress: boolean; slug: string }) {
  const { current, previous } = report;
  const compared = `לעומת ${monthName(report.previousMonth)}`;
  const noPrevious = `אין נתון ב${monthName(report.previousMonth)}`;
  const advice = adviceFor(report, !inProgress);
  const tile = { comparedTo: compared, noChange: noPrevious };

  return (
    <>
      {inProgress && (
        <Banner tone="info" icon="clock">
          החודש עוד לא נגמר, והמספרים ימשיכו להתעדכן.
        </Banner>
      )}

      <section aria-label={`הנתונים של ${monthLabel(report.month)}`}>
        <div className="tp-kpis">
          <KpiTile
            label="צפיות בדף העסק"
            value={String(current.pageViews)}
            change={percentChange(current.pageViews, previous.pageViews)}
            {...tile}
          />
          <KpiTile
            label="התחילו ליצור קשר"
            value={String(current.contactStarts)}
            change={percentChange(current.contactStarts, previous.contactStarts)}
            {...tile}
          />
          <KpiTile
            label="פניות שהתקבלו"
            value={String(current.inquiries)}
            change={percentChange(current.inquiries, previous.inquiries)}
            {...tile}
          />
          <KpiTile
            label="עבודות שנסגרו"
            value={String(current.inquiriesWon)}
            change={percentChange(current.inquiriesWon, previous.inquiriesWon)}
            {...tile}
          />
          <KpiTile
            label="זמן מענה ראשון (חציון)"
            value={minutesText(current.firstReplyMinutes)}
            change={minutesChange(current.firstReplyMinutes, previous.firstReplyMinutes)}
            goodWhen="down"
            {...tile}
          />
          <KpiTile
            label="ביקורות חדשות"
            value={String(current.newReviews)}
            change={percentChange(current.newReviews, previous.newReviews)}
            {...tile}
          />
          <KpiTile
            label="הציון הממוצע של הביקורות החדשות"
            value={scoreText(current.ratingAverage)}
            change={pointsChange(current.ratingAverage, previous.ratingAverage)}
            {...tile}
          />
        </div>
      </section>

      {report.overall.count > 0 && (
        <Card small>
          <p className={styles.overall}>
            <Icon name="star" /> הדירוג הכולל של העסק: <bdi>{scoreText(report.overall.average)}</bdi> מתוך{" "}
            <bdi>{report.overall.count}</bdi> ביקורות.
          </p>
        </Card>
      )}

      {advice.length > 0 && (
        <Card className={styles.advice} as="section" aria-labelledby="report-advice">
          <h2 id="report-advice" className={styles.sectionTitle}>
            מה כדאי לשפר
          </h2>
          <ul className={styles.adviceList}>
            {advice.map((line) => (
              <li key={line.id} className={styles.adviceItem}>
                <p>{line.text}</p>
                {line.to && (
                  <ButtonLink to={`/o/${slug}/${line.to}`} variant="secondary" size="sm">
                    {line.linkLabel}
                  </ButtonLink>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
