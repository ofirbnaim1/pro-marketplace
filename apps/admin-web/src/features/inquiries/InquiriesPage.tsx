import { useState } from "react";
import { Link } from "react-router";
import { Button, Chip, CountBadge, EmptyState, Segmented, Skeleton } from "../../shared/design-system";
import { useStudio } from "../console/studio";
import {
  inquiryError,
  statusLabels,
  statusTones,
  urgencyLabels,
  useBusinessInquiries,
  waitingText,
  whenText,
  type InquirySummary,
} from "./inquiries";
import styles from "./inquiries.module.css";

type Filter = "all" | "unread" | "new" | "open";

const filters: { value: Filter; label: string }[] = [
  { value: "all", label: "הכול" },
  { value: "unread", label: "לא נקראו" },
  { value: "new", label: "חדשות" },
  { value: "open", label: "פתוחות" },
];

const isOpen = (item: InquirySummary) => item.status !== "closed" && item.status !== "won" && item.status !== "lost";

/**
 * `/o/:slug/inquiries` (docs/51 section 3.2, task M-5): the business's inbox. Each row is one customer who chose this
 * business, the latest conversation first, with its status and the customer's messages not read yet.
 */
export function InquiriesPage() {
  const studio = useStudio();
  const inquiries = useBusinessInquiries(studio.organizationId);
  const [filter, setFilter] = useState<Filter>("all");
  const items = (inquiries.data?.items ?? []).filter((item) =>
    filter === "unread"
      ? item.unread > 0
      : filter === "new"
        ? item.status === "new"
        : filter === "open"
          ? isOpen(item)
          : true,
  );

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <span className="tp-eyebrow">
          <bdi>{studio.displayName}</bdi>
        </span>
        <h1 className={styles.title}>פניות מלקוחות</h1>
        {inquiries.data && (
          <p className="tp-muted">
            {inquiries.data.unreadConversations > 0 ? `${waitingText(inquiries.data.unreadConversations)}. ` : ""}
            לקוחות בוחרים לרוב את מי שעונה ראשון.
          </p>
        )}
      </header>

      <Segmented label="סינון הפניות" options={filters} value={filter} onChange={setFilter} />

      {inquiries.isPending ? (
        <div className="tp-stack">
          <Skeleton height={76} />
          <Skeleton height={76} />
        </div>
      ) : inquiries.isError ? (
        <EmptyState
          icon="info"
          title="לא הצלחנו לטעון את הפניות"
          action={
            <Button variant="secondary" onClick={() => void inquiries.refetch()}>
              נסו שוב
            </Button>
          }
        >
          {inquiryError(inquiries.error, "בדקו את החיבור לאינטרנט ונסו שוב.")}
        </EmptyState>
      ) : items.length === 0 ? (
        <EmptyState icon="mail" title={filter === "all" ? "עוד אין פניות" : "אין פניות כאן"}>
          {filter === "all" ? "כשלקוח ישלח פנייה מהעמוד של העסק, היא תופיע כאן ותקבלו התראה." : "נסו סינון אחר."}
        </EmptyState>
      ) : (
        <ul className={styles.rows} aria-label="פניות">
          {items.map((item) => (
            <Row key={item.id} item={item} />
          ))}
        </ul>
      )}
    </div>
  );
}

function Row({ item }: { item: InquirySummary }) {
  return (
    <li>
      <Link to={item.id} className={`tp-card tp-card--sm ${styles.row}`} data-unread={item.unread > 0 || undefined}>
        <span className={styles.rowMain}>
          <span className={styles.rowTop}>
            <strong className={styles.ellipsis}>
              <bdi>{item.customerName ?? "לקוח"}</bdi>
            </strong>
            <time className="tp-caption tp-muted" dateTime={item.lastMessageAt}>
              {whenText(item.lastMessageAt)}
            </time>
          </span>
          <span className={styles.ellipsis}>
            {item.lastAuthor === "business" && <span className="tp-muted">אתם: </span>}
            <bdi>{item.preview}</bdi>
          </span>
          <span className={styles.rowMeta}>
            <Chip tone={statusTones[item.status]}>{statusLabels[item.status]}</Chip>
            <span className="tp-caption tp-muted">
              {item.trade.name} · {item.city.name} · {urgencyLabels[item.urgency]}
            </span>
          </span>
        </span>
        {item.unread > 0 && (
          <CountBadge
            count={item.unread}
            label={item.unread === 1 ? "הודעה חדשה אחת" : `${item.unread} הודעות חדשות`}
          />
        )}
      </Link>
    </li>
  );
}
