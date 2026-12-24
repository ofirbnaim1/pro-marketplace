import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Card, Chip, EmptyState, Icon, IconButton, type IconName } from "../../shared/design-system";
import { addDays, type IsoDate } from "../../shared/utilities/dates";
import { dayName } from "./format";
import styles from "./member.module.css";
import { RichText } from "./richText";
import { useInbox, useMarkRead, useStudio, useStudioClock, type InboxItem, type Studio } from "./studio";
import { ListSkeleton, LoadError, NoStudio } from "./StudioGate";
import { clockTime, studioDate } from "./studioTime";

const title = "התראות";

/**
 * What each kind of in-app notification says when the item does not carry the business's words (`title`/`body`,
 * docs/30 step 7). Unknown kinds are not shown; the studio's class, pass and celebration kinds left with SR-1.
 */
const kinds: Record<string, { title: string; icon: IconName }> = {
  // A message to all the business's customers (docs/30 step 7): its subject comes as `title` and its text as `text`.
  "studio.announcement": { title: "הודעה", icon: "info" },
};

export function knownNotices(items: readonly InboxItem[]): InboxItem[] {
  return items.filter((item) => item.kind in kinds);
}

/** The heading over a day's notices: "היום", "אתמול" or "יום שלישי 13.10". */
function dayHeading(date: IsoDate, today: IsoDate): string {
  if (date === today) return "היום";
  if (date === addDays(today, -1)) return "אתמול";
  return `${dayName(date)} ${date.slice(8, 10)}.${date.slice(5, 7)}`;
}

export function InboxScreen() {
  const studio = useStudio();
  return studio ? <StudioInbox studio={studio} /> : <NoStudio title={title} />;
}

function StudioInbox({ studio }: { studio: Studio }) {
  const inbox = useInbox(studio.id);
  const { timeZone, today } = useStudioClock(studio.id);
  const navigate = useNavigate();
  const items = inbox.data ? knownNotices(inbox.data.items) : [];

  return (
    <main className={`tp-page tp-page--tabbar ${styles.screen} ${styles.narrow}`} aria-busy={inbox.isPending}>
      <header className={styles.header}>
        <IconButton icon="chevron-right" label="חזרה" onClick={() => navigate("/")} />
        <div className={styles.heading}>
          <span className="tp-eyebrow">{studio.name}</span>
          <h1 className={styles.title}>{title}</h1>
        </div>
      </header>

      {inbox.isPending ? (
        <ListSkeleton />
      ) : inbox.isError ? (
        <LoadError error={inbox.error} onRetry={() => void inbox.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState icon="bell" title="אין התראות">
          הודעות מבעלי המקצוע שלך יופיעו כאן.
        </EmptyState>
      ) : (
        <ul className={styles.list} aria-label="התראות">
          {items.map((item, index) => {
            // The list is newest first; the first notice of each day carries that day's heading.
            const day = studioDate(item.createdAt, timeZone);
            const startsDay = index === 0 || studioDate(items[index - 1]!.createdAt, timeZone) !== day;
            return (
              <Notice key={item.id} studio={studio} item={item} heading={startsDay ? dayHeading(day, today) : null} />
            );
          })}
        </ul>
      )}
    </main>
  );
}

function Notice({ studio, item, heading }: { studio: Studio; item: InboxItem; heading: string | null }) {
  const { timeZone } = useStudioClock(studio.id);
  const markRead = useMarkRead(studio.id);
  const kind = kinds[item.kind]!;
  const unread = !item.readAt;
  // "New" stays for this visit, even after the item is marked read below.
  const [arrivedUnread] = useState(unread);
  const { mutate: markItemRead } = markRead;
  const seen = useRef(false);
  useEffect(() => {
    // An item is read once it is shown.
    if (!unread || seen.current) return;
    seen.current = true;
    markItemRead(item.id);
  }, [unread, item.id, markItemRead]);

  return (
    <li className={heading ? styles.noticeDay : undefined}>
      {heading && <h2 className={`tp-eyebrow ${styles.noticeDayTitle}`}>{heading}</h2>}
      <Card small className={styles.notice}>
        <span className="tp-icon-tile tp-icon-tile--sm">
          <Icon name={kind.icon} />
        </span>
        <span className={styles.noticeBody}>
          <span dir="auto" className={styles.noticeTitle}>
            {item.title || kind.title}
          </span>
          <span dir="auto" className={styles.noticeText}>
            <RichText text={item.text ?? item.body ?? ""} links />
          </span>
          {/* The day is the heading above; the card keeps the time. */}
          <span className="tp-caption tp-num">{clockTime(item.createdAt, timeZone)}</span>
        </span>
        {arrivedUnread && <Chip tone="brand">חדש</Chip>}
      </Card>
    </li>
  );
}
