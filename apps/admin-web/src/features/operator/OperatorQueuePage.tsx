import { useQuery } from "@tanstack/react-query";
import { unwrap, type Schemas } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";
import { Banner, Card, Chip, EmptyState, Icon, Skeleton, type IconName } from "../../shared/design-system";
import { daysSince, operatorError } from "./operator";

type Entry = Schemas["OperatorQueueEntry"];

interface Kind {
  label: string;
  hint: string;
  to: string;
  icon: IconName;
}

/** What each kind of waiting work is called, where it is handled, and what the operator does there. */
const kinds: Record<Entry["key"], Kind> = {
  verifications: {
    label: "אימות עסקים",
    hint: "עסקים ששלחו מספרים ומחכים לבדיקה מול הרישום.",
    to: "/operator/verifications",
    icon: "shield",
  },
  reviews: {
    label: "ביקורות לטיפול",
    hint: "ביקורות שנעצרו אוטומטית (קישור, טלפון או ניסוח בעייתי) או שדווחו.",
    to: "/operator/reviews",
    icon: "star",
  },
  ideas: {
    label: "רעיונות חדשים",
    hint: "רעיונות מבעלי מקצוע ומלקוחות שעוד לא נקראו.",
    to: "/operator/ideas",
    icon: "lightbulb",
  },
  subscriptions: {
    label: "מנויים בבעיה",
    hint: "מנויים בפיגור תשלום או מוגבלים.",
    to: "/operator/subscriptions",
    icon: "list",
  },
  webhooks: {
    label: "אירועי תשלום שנכשלו",
    hint: "אירועים מחברת הסליקה שלא טופלו. בדקו במסך המנויים.",
    to: "/operator/subscriptions",
    icon: "info",
  },
  unlisted: {
    label: "עסקים שלא עלו לחיפוש",
    hint: "נרשמו לפני יותר משבוע ועדיין לא מופיעים. שווה לפנות אליהם.",
    to: "/operator/subscriptions",
    icon: "user",
  },
};

export const queueKey = ["operator-queue"] as const;

const ageText = (iso: string) => {
  const days = daysSince(iso);
  return days <= 0 ? "היום" : days === 1 ? "אתמול" : `לפני ${days} ימים`;
};

/**
 * `/operator/queue` (task OPS-2), the operator's landing tab: everything that waits for a human in one place, with the
 * count and the age of the oldest item, each row linking to the screen that handles it.
 */
export function OperatorQueuePage() {
  const api = useApi();
  const queue = useQuery({
    queryKey: queueKey,
    queryFn: () => unwrap(api.GET("/api/v1/platform/queue")),
    retry: false,
  });

  if (queue.isError) {
    return (
      <>
        <h1>ממתין לטיפול</h1>
        <Banner tone="danger" icon="info">
          {operatorError(queue.error, "לא הצלחנו לטעון את הרשימה. נסו שוב.")}
        </Banner>
      </>
    );
  }
  if (!queue.data) {
    return (
      <>
        <h1>ממתין לטיפול</h1>
        <div aria-busy="true" className="tp-stack">
          <span className="tp-sr-only">טוענים את הרשימה…</span>
          <Skeleton height={72} />
          <Skeleton height={72} />
        </div>
      </>
    );
  }

  const waiting = queue.data.items.filter((entry) => entry.count > 0);
  return (
    <>
      <h1>ממתין לטיפול</h1>
      {waiting.length === 0 ? (
        <EmptyState title="הכל טופל" icon="check">
          אין כרגע שום דבר שמחכה לך. המערכת תציג כאן כל דבר חדש שדורש בדיקה.
        </EmptyState>
      ) : (
        <ul className="tp-stack" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {waiting.map((entry) => (
            <li key={entry.key}>
              <QueueRow entry={entry} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function QueueRow({ entry }: { entry: Entry }) {
  const kind = kinds[entry.key];
  return (
    <Card to={kind.to} aria-label={`${kind.label}: ${entry.count}`}>
      <div className="tp-row" style={{ gap: 12, flexWrap: "nowrap", alignItems: "center" }}>
        <Icon name={kind.icon} />
        <div className="tp-stack" style={{ gap: 4, flex: 1, minWidth: 0 }}>
          <strong>{kind.label}</strong>
          <span className="tp-caption tp-muted">{kind.hint}</span>
          {entry.oldestAt && <span className="tp-caption tp-muted">הכי ותיק: {ageText(entry.oldestAt)}</span>}
        </div>
        <Chip tone="neutral">{entry.count}</Chip>
      </div>
    </Card>
  );
}
