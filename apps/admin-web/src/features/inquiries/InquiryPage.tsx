import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router";
import {
  Banner,
  Button,
  ButtonLink,
  Card,
  CardTitle,
  Chip,
  EmptyState,
  Field,
  IconButton,
  Select,
  Skeleton,
  Textarea,
} from "../../shared/design-system";
import { useStudio } from "../console/studio";
import {
  clockText,
  inquiryError,
  settableStatuses,
  statusLabels,
  statusTones,
  urgencyLabels,
  useAnswer,
  useBusinessInquiry,
  useMarkRead,
  useSetStatus,
  type Inquiry,
  type SettableStatus,
} from "./inquiries";
import { displayPhone } from "../../shared/utilities/phones";
import styles from "./inquiries.module.css";
import { MessagePhoto, PhotoPicker } from "./ChatPhotos";

/**
 * `/o/:slug/inquiries/:inquiryId` (docs/51 section 3.2, task M-5): the chat with one customer, who they are and how to
 * reach them (rule R-6), and the status. The customer's text is rendered as React text nodes only.
 */
export function InquiryPage() {
  const studio = useStudio();
  const { inquiryId = "" } = useParams();
  const inquiry = useBusinessInquiry(studio.organizationId, inquiryId);

  if (inquiry.isPending) {
    return (
      <div className={styles.page} aria-busy="true" aria-label="טוען את הפנייה">
        <Skeleton height={48} />
        <Skeleton height={120} />
      </div>
    );
  }
  if (inquiry.isError) {
    return (
      <EmptyState
        icon="info"
        title="הפנייה לא נמצאה"
        titleAs="h1"
        action={
          <ButtonLink to=".." relative="path" variant="secondary">
            לכל הפניות
          </ButtonLink>
        }
      >
        {inquiryError(inquiry.error, "בדקו את החיבור לאינטרנט ונסו שוב.")}
      </EmptyState>
    );
  }
  return <Conversation organizationId={studio.organizationId} inquiry={inquiry.data} />;
}

function Conversation({ organizationId, inquiry }: { organizationId: string; inquiry: Inquiry }) {
  const navigate = useNavigate();
  const answer = useAnswer(organizationId, inquiry.id);
  const setStatus = useSetStatus(organizationId, inquiry.id);
  const { mutate: markRead } = useMarkRead(organizationId, inquiry.id);
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [failure, setFailure] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const customer = inquiry.customer;
  const lastCustomer = [...inquiry.messages].reverse().find((m) => m.author === "customer")?.id;
  const lastMine = [...inquiry.messages].reverse().find((m) => m.author === "business");
  const seen = lastMine && inquiry.otherSideReadAt !== null && inquiry.otherSideReadAt >= lastMine.createdAt;
  const closed = inquiry.status === "closed";

  useEffect(() => {
    markRead();
  }, [lastCustomer, markRead]);

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end" });
  }, [inquiry.messages.length]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const body = text.trim();
    if (!body && files.length === 0) return;
    setFailure(null);
    try {
      await answer.mutateAsync({ body, files });
      setText("");
      setFiles([]);
    } catch (error) {
      setFailure(inquiryError(error));
    }
  };

  const changeStatus = (status: SettableStatus) => {
    setFailure(null);
    setStatus.mutate(status, { onError: (error) => setFailure(inquiryError(error)) });
  };

  return (
    <div className={styles.page}>
      <header className={styles.chatHead}>
        <IconButton icon="chevron-right" label="לכל הפניות" onClick={() => void navigate("..", { relative: "path" })} />
        <div className={styles.head}>
          <h1 className={styles.title}>
            <bdi>{customer?.displayName ?? "לקוח"}</bdi>
          </h1>
          <span className={styles.rowMeta}>
            <Chip tone={statusTones[inquiry.status]}>{statusLabels[inquiry.status]}</Chip>
            <span className="tp-caption tp-muted">
              {inquiry.trade.name} · {inquiry.city.name} · {urgencyLabels[inquiry.urgency]}
            </span>
          </span>
        </div>
      </header>

      <div className={styles.split}>
        <section className={styles.chat} aria-label="השיחה">
          <ol className={styles.messages} aria-label="ההודעות בפנייה">
            {inquiry.messages.map((message) => (
              <li key={message.id} className={styles.message} data-mine={message.author === "business" || undefined}>
                <span className="tp-sr-only">{message.author === "business" ? "אתם:" : "הלקוח:"}</span>
                {message.photoUrl && (
                  <MessagePhoto
                    url={message.photoUrl}
                    thumbnailUrl={message.photoThumbnailUrl}
                    title={
                      message.author === "business" ? "תמונה ששלחתם" : `תמונה מ${customer?.displayName ?? "הלקוח"}`
                    }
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
          {seen && <p className={`tp-caption tp-muted ${styles.receipt}`}>הלקוח קרא</p>}
          <div ref={end} />

          {failure && (
            <Banner tone="danger" icon="info">
              {failure}
            </Banner>
          )}
          {closed ? (
            <Banner tone="info" icon="info">
              הפנייה סגורה. כדי לכתוב ללקוח, שנו את הסטטוס.
            </Banner>
          ) : (
            <form className={`tp-composer ${styles.composer}`} onSubmit={(event) => void submit(event)}>
              <label className="tp-sr-only" htmlFor="inquiry-answer">
                תשובה ללקוח
              </label>
              <Textarea
                id="inquiry-answer"
                rows={2}
                growTo={160}
                maxLength={2000}
                placeholder="כתבו תשובה ללקוח…"
                value={text}
                onChange={(event) => setText(event.target.value)}
              />
              <PhotoPicker
                files={files}
                onChange={setFiles}
                max={inquiry.maxPhotosPerMessage}
                disabled={answer.isPending}
              />
              <div>
                <Button type="submit" loading={answer.isPending} disabled={text.trim() === "" && files.length === 0}>
                  {files.length > 0 ? "שליחה עם התמונות" : "שליחה"}
                </Button>
              </div>
            </form>
          )}
        </section>

        <aside className={styles.side}>
          <Card as="section" aria-labelledby="inquiry-customer">
            <CardTitle id="inquiry-customer">פרטי הלקוח</CardTitle>
            <dl className={styles.facts}>
              <dt>שם</dt>
              <dd>
                <bdi>{customer?.displayName ?? "לקוח"}</bdi>
              </dd>
              {customer?.phone && (
                <>
                  <dt>טלפון</dt>
                  <dd>
                    <a href={`tel:${customer.phone}`} dir="ltr">
                      {displayPhone(customer.phone)}
                    </a>
                  </dd>
                </>
              )}
              {customer?.email && (
                <>
                  <dt>מייל</dt>
                  <dd>
                    <a href={`mailto:${customer.email}`} dir="ltr">
                      {customer.email}
                    </a>
                  </dd>
                </>
              )}
              {inquiry.neighbourhood && (
                <>
                  <dt>שכונה או רחוב</dt>
                  <dd>
                    <bdi>{inquiry.neighbourhood}</bdi>
                  </dd>
                </>
              )}
              {inquiry.preferredTime && (
                <>
                  <dt>מתי נוח</dt>
                  <dd>
                    <bdi>{inquiry.preferredTime}</bdi>
                  </dd>
                </>
              )}
            </dl>
          </Card>
          <Card as="section" aria-labelledby="inquiry-status">
            <CardTitle id="inquiry-status">סטטוס</CardTitle>
            <Field label="מה המצב של הפנייה?">
              <Select
                value={inquiry.status === "new" ? "" : inquiry.status}
                disabled={setStatus.isPending}
                onChange={(event) => changeStatus(event.target.value as SettableStatus)}
              >
                {inquiry.status === "new" && (
                  <option value="" disabled>
                    {statusLabels.new}
                  </option>
                )}
                {settableStatuses.map((status) => (
                  <option key={status} value={status}>
                    {statusLabels[status]}
                  </option>
                ))}
              </Select>
            </Field>
          </Card>
        </aside>
      </div>
    </div>
  );
}
