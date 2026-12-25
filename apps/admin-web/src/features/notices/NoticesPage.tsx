import { Banner, Button, ButtonLink, Card, EmptyState, Skeleton } from "../../shared/design-system";
import { useStudio } from "../console/studio";
import { RichText } from "./richText";
import { noticeTarget, noticeTime, useMarkAllNoticesRead, useMarkNoticeRead, useNotices, type Notice } from "./notices";
import styles from "./notices.module.css";

/**
 * `/o/:slug/notices`, "עדכונים": what the platform tells the business by itself, so nobody has to (docs/60): the
 * monthly report, trial and payment reminders, a page not listed yet, an inquiry waiting, a referral's free month.
 * One column at 360 px and at 1280 px (D15).
 */
export function NoticesPage() {
  const studio = useStudio();
  const notices = useNotices(studio.organizationId);
  const markAll = useMarkAllNoticesRead(studio.organizationId);
  const unread = notices.data?.unreadCount ?? 0;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <span className="tp-eyebrow">ProMarket</span>
          <h1 className={styles.title}>עדכונים</h1>
        </div>
        {unread > 0 && (
          <Button variant="ghost" size="sm" icon="check" loading={markAll.isPending} onClick={() => markAll.mutate()}>
            סימון הכל כנקרא
          </Button>
        )}
      </header>

      {notices.isPending ? (
        <div className={styles.list} aria-busy="true">
          <Skeleton height={88} />
          <Skeleton height={88} />
        </div>
      ) : notices.isError ? (
        <Banner tone="danger" icon="info">
          לא הצלחנו לטעון את העדכונים. נסו לרענן את העמוד.
        </Banner>
      ) : notices.data.items.length === 0 ? (
        <EmptyState title="אין עדכונים עדיין" icon="bell">
          כאן יופיעו הדוח החודשי, תזכורות על המנוי ועל פניות שמחכות, וחודשים חינם על הזמנת בעלי מקצוע.
        </EmptyState>
      ) : (
        <ul className={styles.list} aria-label="העדכונים של העסק">
          {notices.data.items.map((notice) => (
            <NoticeCard key={notice.id} notice={notice} />
          ))}
        </ul>
      )}
    </div>
  );
}

function NoticeCard({ notice }: { notice: Notice }) {
  const studio = useStudio();
  const markRead = useMarkNoticeRead(studio.organizationId);
  const unread = !notice.readAt;
  const target = noticeTarget(notice.kind);
  const read = () => {
    if (unread) markRead.mutate(notice.id);
  };

  return (
    <li>
      <Card className={styles.card} data-unread={unread || undefined}>
        <div className={styles.cardHead}>
          {unread && <span className={styles.dot} aria-label="לא נקרא" role="img" />}
          <h2 className={styles.cardTitle}>{notice.title ?? "עדכון מ־ProMarket"}</h2>
        </div>
        {notice.body && (
          <div className={styles.body}>
            <RichText text={notice.body} />
          </div>
        )}
        <div className={styles.foot}>
          <span className="tp-caption tp-muted">{noticeTime(notice.createdAt)}</span>
          <span className={styles.actions}>
            {target && (
              <ButtonLink to={`/o/${studio.slug}/${target.to}`} variant="secondary" size="sm" onClick={read}>
                {target.label}
              </ButtonLink>
            )}
            {unread && (
              <Button variant="ghost" size="sm" onClick={read} loading={markRead.isPending}>
                סימון כנקרא
              </Button>
            )}
          </span>
        </div>
      </Card>
    </li>
  );
}
