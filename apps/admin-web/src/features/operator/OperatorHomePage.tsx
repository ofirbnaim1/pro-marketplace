import { Link } from "react-router";
import { Banner, Card, EmptyState, PageHeader, Skeleton } from "../../shared/design-system";
import styles from "./operator.module.css";
import { daysSince, operatorError, useOperatorCounts } from "./operator";

/** `/operator`: what waits for the team, with the longest wait in each queue, one tap from the queue. */
export function OperatorHomePage() {
  const counts = useOperatorCounts();
  const error = counts.verifications.error ?? counts.reports.error ?? counts.subscriptions.error;
  const loaded =
    counts.verifications.count !== undefined &&
    counts.reports.count !== undefined &&
    counts.subscriptions.count !== undefined;
  const total = (counts.verifications.count ?? 0) + (counts.reports.count ?? 0) + (counts.subscriptions.count ?? 0);

  const wait = (oldest: string | null | undefined) => {
    if (!oldest) return null;
    const days = daysSince(oldest);
    return days === 0
      ? "הוותיק ביותר מחכה מהיום"
      : days === 1
        ? "הוותיק ביותר מחכה יום"
        : `הוותיק ביותר מחכה ${days} ימים`;
  };

  const tiles = [
    {
      to: "/operator/verifications",
      title: "אימות עסקים",
      count: counts.verifications.count,
      note: wait(counts.verifications.oldest) ?? "אין עסקים שמחכים",
    },
    {
      to: "/operator/reviews",
      title: "דיווחים על ביקורות",
      count: counts.reports.count,
      note: wait(counts.reports.oldest) ?? "אין דיווחים פתוחים",
    },
    {
      to: "/operator/subscriptions",
      title: "מנויים לטיפול",
      count: counts.subscriptions.count,
      note: "ממתינים לתשלום או מושהים",
    },
  ];

  return (
    <>
      <PageHeader
        title="מה מחכה לטיפול"
        description="התורים של הצוות, מהישן לחדש. על דיווחים בנושא ביקורות יש להחליט תוך 3 ימים."
      />
      {error ? (
        <Banner tone="danger" icon="info">
          {operatorError(error, "לא הצלחנו לטעון את התורים. נסו שוב.")}
        </Banner>
      ) : !loaded ? (
        <Skeleton height={140} />
      ) : (
        <>
          {total === 0 && (
            <EmptyState icon="check" title="הכול מטופל">
              אין עסקים לאימות, דיווחים פתוחים או מנויים שדורשים טיפול.
            </EmptyState>
          )}
          <div className={styles.tiles}>
            {tiles.map((tile) => (
              <Card key={tile.to} as="section" aria-label={tile.title}>
                <Link to={tile.to} className={styles.tile}>
                  <span className="tp-muted">{tile.title}</span>
                  <span className={styles.tileNumber}>{tile.count}</span>
                  <span className="tp-caption tp-muted">{tile.note}</span>
                </Link>
              </Card>
            ))}
          </div>
        </>
      )}
    </>
  );
}
