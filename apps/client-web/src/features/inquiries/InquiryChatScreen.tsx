import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import {
  BackHeader,
  Banner,
  Button,
  ButtonLink,
  Chip,
  EmptyState,
  Skeleton,
  Textarea,
} from "../../shared/design-system";
import {
  clockText,
  inquiryError,
  statusLabels,
  statusTones,
  urgencyLabels,
  useCloseInquiry,
  useMarkInquiryRead,
  useMyInquiry,
  useOpenReviewLink,
  useSendMessage,
  type Inquiry,
} from "./inquiries";

import styles from "./inquiries.module.css";
import { useGoBack } from "../../shared/BackButton";
import { MessagePhoto, PhotoPicker } from "./ChatPhotos";
import { ComplaintsPanel } from "../complaints/ComplaintsPanel";

/**
 * `/me/inquiries/<id>` (docs/51 section 3.1, task M-5): the chat with the business, oldest first, the read receipt under
 * the customer's last message, and closing the inquiry. Every text is a React text node; nothing is rendered as HTML.
 */
export function InquiryChatScreen() {
  const { inquiryId = "" } = useParams();
  const inquiry = useMyInquiry(inquiryId);

  if (inquiry.isPending) {
    return (
      <main className={`tp-page tp-page--tabbar ${styles.chatPage}`} aria-busy="true" aria-label="טוענים את השיחה">
        <Skeleton height={48} />
        <Skeleton height={80} />
        <Skeleton height={80} />
      </main>
    );
  }
  if (inquiry.isError) {
    return (
      <main className="tp-page tp-page--center">
        <EmptyState
          icon="info"
          title="הפנייה לא נמצאה"
          titleAs="h1"
          action={
            <ButtonLink to="/me/inquiries" variant="secondary">
              להפניות שלי
            </ButtonLink>
          }
        >
          {inquiryError(inquiry.error, "בדקו שיש חיבור לאינטרנט ונסו שוב.")}
        </EmptyState>
      </main>
    );
  }
  return <Chat inquiry={inquiry.data} />;
}

function Chat({ inquiry }: { inquiry: Inquiry }) {
  const navigate = useNavigate();
  // Always the list: one step back would be the contact form after a first message.
  const back = useGoBack("/me/inquiries", true);
  const send = useSendMessage(inquiry.id);
  const close = useCloseInquiry(inquiry.id);
  const reviewLink = useOpenReviewLink(inquiry.id);
  const { mutate: markRead } = useMarkInquiryRead(inquiry.id);
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  // Back from the contact form when its photos could not be sent (the inquiry itself was).
  const location = useLocation();
  const [failure, setFailure] = useState<string | null>(
    (location.state as { photoFailure?: string } | null)?.photoFailure ?? null,
  );
  const end = useRef<HTMLDivElement>(null);
  const lastBusiness = [...inquiry.messages].reverse().find((m) => m.author === "business")?.id;
  const lastMine = [...inquiry.messages].reverse().find((m) => m.author === "customer");
  const seen = lastMine && inquiry.otherSideReadAt !== null && inquiry.otherSideReadAt >= lastMine.createdAt;
  const closed = inquiry.status === "closed";

  // Opening the chat, or a new answer arriving while it is open, reads it.
  useEffect(() => {
    markRead();
  }, [lastBusiness, markRead]);

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end" });
  }, [inquiry.messages.length]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const body = text.trim();
    if (!body && files.length === 0) return;
    setFailure(null);
    try {
      await send.mutateAsync({ body, files });
      setText("");
      setFiles([]);
    } catch (error) {
      setFailure(inquiryError(error));
    }
  };

  const writeReview = () =>
    reviewLink.mutate(undefined, {
      onSuccess: ({ token }) => void navigate({ pathname: "/r", hash: `#${token}` }),
      onError: (error) => setFailure(inquiryError(error)),
    });

  const business = inquiry.business;
  return (
    <main className={`tp-page tp-page--tabbar ${styles.chatPage}`}>
      <BackHeader label="חזרה להפניות שלי" onBack={back}>
        <div className={styles.chatTitle}>
          <h1 className={styles.title}>
            {business?.slug ? (
              <Link to={`/p/${business.slug}`}>
                <bdi>{business.displayName}</bdi>
              </Link>
            ) : (
              <bdi>{business?.displayName ?? "עסק"}</bdi>
            )}
          </h1>
          <span className={styles.rowMeta}>
            <Chip tone={statusTones[inquiry.status]}>{statusLabels[inquiry.status]}</Chip>
            <span className="tp-caption tp-muted">
              {inquiry.trade.name} · {inquiry.city.name}
              {inquiry.neighbourhood && (
                <>
                  {" · "}
                  <bdi>{inquiry.neighbourhood}</bdi>
                </>
              )}
              {" · "}
              {urgencyLabels[inquiry.urgency]}
            </span>
          </span>
        </div>
      </BackHeader>

      <ol className={styles.messages} aria-label="ההודעות בפנייה">
        {inquiry.messages.map((message) => (
          <li key={message.id} className={styles.message} data-mine={message.author === "customer" || undefined}>
            <span className="tp-sr-only">
              {message.author === "customer" ? "אתם:" : `${business?.displayName ?? "העסק"}:`}
            </span>
            {message.photoUrl && (
              <MessagePhoto
                url={message.photoUrl}
                thumbnailUrl={message.photoThumbnailUrl}
                title={message.author === "customer" ? "תמונה ששלחתם" : `תמונה מ${business?.displayName ?? "העסק"}`}
              />
            )}
            {message.body && (
              <p className={styles.body}>
                <bdi>{message.body}</bdi>
              </p>
            )}
            <time className={styles.time} dateTime={message.createdAt}>
              {clockText(message.createdAt)}
            </time>
          </li>
        ))}
      </ol>
      {seen && <p className={`tp-caption tp-muted ${styles.receipt}`}>העסק קרא</p>}
      <div ref={end} />

      {inquiry.reviewAvailable && (
        <section className={`tp-card tp-stack ${styles.reviewAsk}`} aria-labelledby="review-ask">
          <h2 id="review-ask">
            איך הייתה העבודה עם <bdi>{business?.displayName ?? "העסק"}</bdi>?
          </h2>
          <p className="tp-muted">דירוג קצר עוזר ללקוחות אחרים לבחור בעל מקצוע.</p>
          <Button type="button" icon="star" disabled={reviewLink.isPending} onClick={writeReview}>
            כתיבת ביקורת
          </Button>
        </section>
      )}

      <ComplaintsPanel inquiryId={inquiry.id} businessName={business?.displayName ?? "העסק"} />

      {closed ? (
        <Banner tone="info" icon="info">
          הפנייה סגורה. כדי לחדש אותה, פנו לעסק דרך דף העסק.
        </Banner>
      ) : (
        <form className={`tp-composer ${styles.composer}`} onSubmit={(event) => void submit(event)}>
          {failure && (
            <Banner tone="danger" icon="info">
              {failure}
            </Banner>
          )}
          <label className="tp-sr-only" htmlFor="inquiry-message">
            הודעה לעסק
          </label>
          <Textarea
            id="inquiry-message"
            rows={2}
            growTo={160}
            maxLength={2000}
            placeholder="כתבו הודעה"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <PhotoPicker files={files} onChange={setFiles} max={inquiry.maxPhotosPerMessage} disabled={send.isPending} />
          <div className={styles.composerActions}>
            <Button type="submit" loading={send.isPending} disabled={text.trim() === "" && files.length === 0}>
              {files.length > 0 ? "שליחה עם התמונות" : "שליחה"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={close.isPending}
              onClick={() => close.mutate(undefined, { onError: (error) => setFailure(inquiryError(error)) })}
            >
              סגירת הפנייה
            </Button>
          </div>
        </form>
      )}
    </main>
  );
}
