import type { Schemas } from "@promarket/api-client";
import { Card } from "../../shared/design-system";
import { useStudioTimeZone } from "../../shared/studio/timeZone";
import { dateIn, formatDate, toIsoDate } from "../../shared/utilities/dates";
import { displayPhone } from "../../shared/utilities/phones";
import styles from "./person.module.css";

type PersonDetail = Schemas["PersonDetail"];

/** The person at a glance on a computer (#488): how to reach them, and since when they are on record. */
export function PersonSummary({ person }: { person: PersonDetail }) {
  const { timeZone } = useStudioTimeZone();
  // The day on the studio's clock, not the browser's; the browser's until the studio's zone has loaded.
  const since = timeZone ? dateIn(person.createdAt, timeZone) : toIsoDate(new Date(person.createdAt));
  return (
    <Card as="section" aria-label="סיכום" className={styles.summary}>
      <dl>
        <div>
          <dt>טלפון</dt>
          <dd>{person.primaryPhone ? <bdi className="tp-ltr">{displayPhone(person.primaryPhone)}</bdi> : "—"}</dd>
        </div>
        <div>
          <dt>מייל</dt>
          <dd>
            {person.primaryEmail ? (
              <bdi className={`tp-ltr ${styles.clip}`} title={person.primaryEmail}>
                {person.primaryEmail}
              </bdi>
            ) : (
              "—"
            )}
          </dd>
        </div>
        <div>
          <dt>ברשומות מאז</dt>
          <dd className="tp-num">{formatDate(since)}</dd>
        </div>
      </dl>
    </Card>
  );
}
