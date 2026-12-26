import { useEffect, useState } from "react";
import { Card, CardTitle, Chip } from "../../shared/design-system";
import { dayText, openStatus, WEEKDAY_NAMES, jerusalemNow, type HoursDay } from "./openingHours";
import styles from "./business.module.css";

/** The "open now" badge for a page's hours, from the visitor's clock read in Asia/Jerusalem; nothing without hours. */
export function OpenNowChip({ hours }: { hours: readonly HoursDay[] | null }) {
  const now = useMinuteClock();
  const status = openStatus(hours, now);
  if (!status) return null;
  return <Chip tone={status.open ? "success" : "neutral"}>{status.open ? "פתוח עכשיו" : "סגור כרגע"}</Chip>;
}

/** The week, today first marked, with the open or closed line from now (task HOURS-1). */
export function HoursCard({ hours, emergency }: { hours: readonly HoursDay[] | null; emergency: boolean }) {
  const now = useMinuteClock();
  if (!hours && !emergency) return null;
  const status = openStatus(hours, now);
  const today = jerusalemNow(now).weekday;
  return (
    <Card as="section" aria-labelledby="business-hours">
      <CardTitle id="business-hours">שעות פעילות</CardTitle>
      {emergency && (
        <p className={styles.hoursLine}>
          <Chip tone="warning">שירות חירום 24/7</Chip>
        </p>
      )}
      {status && (
        <p className={styles.hoursLine}>
          <strong className={status.open ? styles.openNow : undefined}>{status.label}</strong>
        </p>
      )}
      {hours && (
        <ul className={styles.hours}>
          {WEEKDAY_NAMES.map((name, weekday) => (
            <li key={name} className={styles.hoursRow} aria-current={weekday === today ? "date" : undefined}>
              <span className={weekday === today ? styles.today : undefined}>{`יום ${name}`}</span>
              <span className={styles.hoursValue}>{dayText(hours.find((day) => day.weekday === weekday))}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="tp-muted">הזמנים לפי שעון ישראל.</p>
    </Card>
  );
}

/** The current moment, refreshed each minute, so a page left open turns from open to closed by itself. */
function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}
