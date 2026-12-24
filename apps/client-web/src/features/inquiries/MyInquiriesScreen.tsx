import { Link } from "react-router";
import { Button, ButtonLink, Chip, CountBadge, EmptyState, Skeleton } from "../../shared/design-system";
import { inquiryError, statusLabels, statusTones, useMyInquiries, whenText, type InquirySummary } from "./inquiries";
import styles from "./inquiries.module.css";

/**
 * "הפניות שלי", `/me/inquiries` (docs/51 section 3.1, task M-5): every business the customer contacted, the latest
 * conversation first, with its status and the business's messages not read yet.
 */
export function MyInquiriesScreen() {
  const inquiries = useMyInquiries();

  return (
    <main className={`tp-page tp-page--tabbar ${styles.listPage}`} aria-busy={inquiries.isPending}>
      <header className={styles.formHead}>
        <h1 className={styles.title}>הפניות שלי</h1>
        <p className="tp-muted">השיחות שלך עם בעלי המקצוע שפנית אליהם.</p>
      </header>

      {inquiries.isPending ? (
        <div className="tp-stack">
          <Skeleton height={76} />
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
      ) : inquiries.data.items.length === 0 ? (
        <EmptyState
          icon="wrench"
          title="עוד לא שלחת פניות"
          action={
            <ButtonLink to="/" variant="secondary">
              למציאת בעל מקצוע
            </ButtonLink>
          }
        >
          בחרו בעל מקצוע ושלחו לו פנייה מהעמוד שלו. התשובות יגיעו לכאן.
        </EmptyState>
      ) : (
        <ul className={styles.rows} aria-label="הפניות שלי">
          {inquiries.data.items.map((item) => (
            <InquiryRow key={item.id} item={item} />
          ))}
        </ul>
      )}
    </main>
  );
}

function InquiryRow({ item }: { item: InquirySummary }) {
  const name = item.business?.displayName ?? "עסק";
  return (
    <li>
      <Link
        to={`/me/inquiries/${item.id}`}
        className={`tp-card tp-card--sm ${styles.row}`}
        data-unread={item.unread > 0 || undefined}
      >
        <span className={styles.rowMain}>
          <span className={styles.rowTop}>
            <strong className={styles.rowName}>
              <bdi>{name}</bdi>
            </strong>
            <time className="tp-caption tp-muted" dateTime={item.lastMessageAt}>
              {whenText(item.lastMessageAt)}
            </time>
          </span>
          <span className={styles.rowPreview}>
            {item.lastAuthor === "customer" && <span className="tp-muted">את/ה: </span>}
            <bdi>{item.preview}</bdi>
          </span>
          <span className={styles.rowMeta}>
            <Chip tone={statusTones[item.status]}>{statusLabels[item.status]}</Chip>
            <span className="tp-caption tp-muted">
              {item.trade.name} · {item.city.name}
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
