import { useState } from "react";
import { Link } from "react-router";
import {
  Button,
  Chip,
  CountBadge,
  EmptyState,
  Input,
  PageHeader,
  Segmented,
  Skeleton,
} from "../../shared/design-system";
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

const filterText: Record<Filter, string> = { all: "הכול", unread: "לא נקראו", new: "חדשות", open: "פתוחות" };

const isOpen = (item: InquirySummary) => item.status !== "closed" && item.status !== "won" && item.status !== "lost";

const matches = (item: InquirySummary, filter: Filter) =>
  filter === "unread"
    ? item.unread > 0
    : filter === "new"
      ? item.status === "new"
      : filter === "open"
        ? isOpen(item)
        : true;

/**
 * `/o/:slug/inquiries` (docs/51 section 3.2, task M-5): the business's inbox. Each row is one customer who chose this
 * business, the latest conversation first, with its status and the customer's messages not read yet. Filters carry
 * their counts; the search looks at the customer, the last message, the trade and the city.
 */
export function InquiriesPage() {
  const studio = useStudio();
  const inquiries = useBusinessInquiries(studio.organizationId);
  const [filter, setFilter] = useState<Filter>("all");
  const [term, setTerm] = useState("");
  const all = inquiries.data?.items ?? [];
  const needle = term.trim().toLowerCase();
  const found = all.filter((item) =>
    needle
      ? [item.customerName ?? "", item.preview, item.trade.name, item.city.name].some((text) =>
          text.toLowerCase().includes(needle),
        )
      : true,
  );
  const items = found.filter((item) => matches(item, filter));
  const filters = (Object.keys(filterText) as Filter[]).map((value) => ({
    value,
    label: all.length
      ? `${filterText[value]} ${found.filter((item) => matches(item, value)).length}`
      : filterText[value],
  }));

  return (
    <div className={styles.page}>
      <PageHeader
        eyebrow={<bdi>{studio.displayName}</bdi>}
        title="פניות מלקוחות"
        description={
          inquiries.data
            ? `${inquiries.data.unreadConversations > 0 ? `${waitingText(inquiries.data.unreadConversations)}. ` : ""}לרוב, לקוחות בוחרים את מי שעונה ראשון.`
            : undefined
        }
      />

      <Segmented label="סינון הפניות" options={filters} value={filter} onChange={setFilter} />
      {all.length > 0 && (
        <Input
          search
          type="search"
          aria-label="חיפוש בפניות"
          placeholder="חיפוש לפי שם לקוח, הודעה, תחום או עיר"
          value={term}
          onChange={(event) => setTerm(event.target.value)}
        />
      )}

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
        <EmptyState
          icon={needle ? "search" : "mail"}
          title={needle ? "לא נמצאה פנייה שמתאימה" : filter === "all" ? "עוד אין פניות" : "אין פניות בסינון הזה"}
        >
          {needle
            ? "נסו חיפוש אחר או נקו אותו."
            : filter === "all"
              ? "כשלקוח ישלח פנייה מדף העסק, היא תופיע כאן ותקבלו התראה."
              : "בחרו סינון אחר כדי לראות את שאר הפניות."}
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
