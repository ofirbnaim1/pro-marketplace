import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { unwrap, type Schemas } from "@promarket/api-client";
import { Fragment, useState } from "react";
import { Link } from "react-router";
import { useApi } from "../../api/ApiProvider";
import { errorMessage, hasCode } from "../../api/errors";
import {
  Banner,
  Button,
  Card,
  Chip,
  Dialog,
  EmptyState,
  Field,
  Segmented,
  Select,
  Skeleton,
  Textarea,
  useToast,
  PageHeader,
} from "../../shared/design-system";
import { useStudio } from "../console/studio";
import { ReviewRequests } from "./ReviewRequests";
import styles from "./reviews.module.css";
import {
  reportReasons,
  reviewStatus,
  scoreParameters,
  scoresLine,
  scoreText,
  shortDay,
  stars,
  type Rating,
  type ReportReason,
} from "./reviewText";

type BusinessReview = Schemas["BusinessReview"];

const reviewsKey = (organizationId: string) => ["business-reviews", organizationId] as const;

/**
 * `/o/:slug/reviews` (docs/51 section 3.2, docs/55): the business's reviews in every state with its rating; reply once
 * publicly, report one to the operators (rule R-5: never edit or delete); and the review requests to past customers.
 */
export function ReviewsPage() {
  const studio = useStudio();
  const [tab, setTab] = useState<"reviews" | "requests">("reviews");
  return (
    <>
      <PageHeader eyebrow={<bdi>{studio.displayName}</bdi>} title="ביקורות" />
      <Segmented
        label="מה להציג"
        value={tab}
        onChange={setTab}
        options={[
          { value: "reviews", label: "ביקורות" },
          { value: "requests", label: "בקשות ביקורת" },
        ]}
      />
      {tab === "reviews" ? <ReviewList /> : <ReviewRequests />}
    </>
  );
}

function ReviewList() {
  const api = useApi();
  const studio = useStudio();
  const [reporting, setReporting] = useState<BusinessReview | null>(null);
  const [filter, setFilter] = useState<"all" | "waiting">("all");
  const reviews = useInfiniteQuery({
    queryKey: reviewsKey(studio.organizationId),
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET("/api/v1/organizations/{organizationId}/business/reviews", {
          params: { path: { organizationId: studio.organizationId }, query: pageParam ? { before: pageParam } : {} },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextBefore ?? undefined,
  });

  if (reviews.isError) {
    return (
      <Banner tone="danger" icon="info">
        {errorMessage(reviews.error, "לא הצלחנו לטעון את הביקורות. נסו שוב.")}
      </Banner>
    );
  }
  if (!reviews.data) {
    return (
      <div aria-busy="true" className="tp-stack">
        <span className="tp-sr-only">טוענים את הביקורות…</span>
        <Skeleton height={120} />
        <Skeleton height={120} />
      </div>
    );
  }

  const rating = reviews.data.pages[0]!.rating;
  const all = reviews.data.pages.flatMap((page) => page.items);
  const waiting = all.filter((review) => review.status === "published" && !review.reply);
  const items = filter === "waiting" ? waiting : all;
  return (
    <div className="tp-stack">
      <RatingCard rating={rating} />
      {all.length > 0 && (
        <Segmented
          label="סינון הביקורות"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: `הכול ${all.length}` },
            { value: "waiting", label: `ממתינות לתגובה ${waiting.length}` },
          ]}
        />
      )}
      {all.length > 0 && items.length === 0 ? (
        <EmptyState icon="check" title="אין ביקורות שממתינות לתגובה">
          ביקורת חדשה שתתפרסם תופיע כאן עד שתגיבו עליה.
        </EmptyState>
      ) : items.length === 0 ? (
        <EmptyState icon="star" title="עוד אין ביקורות">
          שלחו בקשת ביקורת ללקוחות שעבדתם איתם, והביקורות שלהם יופיעו כאן ובדף העסק.
        </EmptyState>
      ) : (
        <ul className="tp-stack" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {items.map((review) => (
            <li key={review.id}>
              <ReviewCard review={review} onReport={() => setReporting(review)} />
            </li>
          ))}
        </ul>
      )}
      {reviews.hasNextPage && (
        <Button variant="secondary" loading={reviews.isFetchingNextPage} onClick={() => void reviews.fetchNextPage()}>
          עוד ביקורות
        </Button>
      )}
      <ReportDialog review={reporting} onClose={() => setReporting(null)} />
    </div>
  );
}

function RatingCard({ rating }: { rating: Rating }) {
  return (
    <Card as="section" aria-label="הדירוג של העסק">
      {rating.count === 0 ? (
        <p className="tp-muted">עוד אין דירוג. הדירוג מחושב מהביקורות המפורסמות.</p>
      ) : (
        <div className={styles.rating}>
          <div className={styles.overall}>
            <div className={styles.big}>{scoreText(rating.overall)}</div>
            <span className={styles.stars} aria-hidden="true">
              {rating.overall === null || rating.overall === undefined ? "" : stars(rating.overall)}
            </span>
            <div className="tp-muted">{rating.count === 1 ? "ביקורת אחת" : `${rating.count} ביקורות`}</div>
          </div>
          <dl className={styles.scores}>
            {scoreParameters.map((p) => {
              const score = rating[p.key];
              return (
                <Fragment key={p.key}>
                  <dt>{p.label}</dt>
                  <dd className={styles.bar} aria-hidden="true">
                    <span className={styles.fill} style={{ inlineSize: `${((score ?? 0) / 5) * 100}%` }} />
                  </dd>
                  <dd className="tp-num">{scoreText(score)}</dd>
                </Fragment>
              );
            })}
          </dl>
        </div>
      )}
    </Card>
  );
}

function ReviewCard({ review, onReport }: { review: BusinessReview; onReport: () => void }) {
  const api = useApi();
  const studio = useStudio();
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const [replying, setReplying] = useState(false);
  const status = reviewStatus[review.status] ?? { text: review.status, tone: "neutral" as const };
  const reply = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST("/api/v1/organizations/{organizationId}/business/reviews/{reviewId}/reply", {
          params: { path: { organizationId: studio.organizationId, reviewId: review.id } },
          body: { text: text.trim() },
        }),
      ),
    onSuccess: async () => {
      setReplying(false);
      await queryClient.invalidateQueries({ queryKey: reviewsKey(studio.organizationId) });
    },
  });

  return (
    <Card as="article" aria-label={`ביקורת של ${review.reviewerName ?? "לקוח מאומת"}`}>
      <div className="tp-row" style={{ justifyContent: "space-between" }}>
        <strong>
          <bdi>{review.reviewerName ?? "לקוח מאומת"}</bdi>
        </strong>
        <span className="tp-row" style={{ gap: 6 }}>
          <Chip tone={status.tone}>{status.text}</Chip>
          {review.status === "held" && (
            <Link to={`/o/${studio.slug}/rules#reviews`} className="tp-caption">
              למה?
            </Link>
          )}
          {review.source === "review_request" && <Chip plain>בהזמנת העסק</Chip>}
        </span>
      </div>
      <p style={{ margin: "6px 0" }}>
        <span aria-label={`${review.scores.overall} מתוך 5`} style={{ color: "var(--cat-amber)" }}>
          {stars(review.scores.overall)}
        </span>{" "}
        <span className="tp-muted">
          {scoreText(review.scores.overall)} · {shortDay(review.createdAt)}
        </span>
      </p>
      <p className="tp-muted" style={{ margin: 0, fontSize: "0.875rem" }}>
        {scoresLine(review.scores)}
      </p>
      {review.text && (
        <p style={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>
          <bdi>{review.text}</bdi>
        </p>
      )}
      {review.reply ? (
        <p
          style={{
            background: "var(--brand-soft)",
            padding: "8px 12px",
            borderRadius: "var(--radius-md)",
            whiteSpace: "pre-line",
          }}
        >
          <strong>התגובה שלכם: </strong>
          <bdi>{review.reply.text}</bdi>
        </p>
      ) : replying ? (
        <div className="tp-stack">
          <Field label="התגובה שלכם" help="התגובה מתפרסמת ליד הביקורת. אפשר להגיב פעם אחת בלבד, ואי אפשר לערוך אותה.">
            <Textarea value={text} onChange={(event) => setText(event.target.value)} maxLength={1000} rows={3} />
          </Field>
          {reply.isError && (
            <Banner tone="danger" icon="info">
              {hasCode(reply.error, "review.already_replied")
                ? "כבר הגבתם על הביקורת הזו."
                : errorMessage(reply.error, "לא הצלחנו לפרסם את התגובה. נסו שוב.")}
            </Banner>
          )}
          <div className="tp-row">
            <Button loading={reply.isPending} disabled={!text.trim()} onClick={() => reply.mutate()}>
              פרסום התגובה
            </Button>
            <Button variant="ghost" onClick={() => setReplying(false)}>
              ביטול
            </Button>
          </div>
        </div>
      ) : null}
      <div className="tp-row">
        {!review.reply && !replying && review.status !== "hidden_by_operator" && (
          <Button variant="secondary" size="sm" onClick={() => setReplying(true)}>
            תגובה
          </Button>
        )}
        {review.reportedByBusiness ? (
          <span className="tp-muted">הדיווח שלכם בבדיקה</span>
        ) : (
          review.status !== "hidden_by_operator" && (
            <Button variant="ghost" size="sm" onClick={onReport}>
              דיווח
            </Button>
          )
        )}
      </div>
    </Card>
  );
}

function ReportDialog({ review, onClose }: { review: BusinessReview | null; onClose: () => void }) {
  const api = useApi();
  const studio = useStudio();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState<ReportReason>("abuse");
  const [note, setNote] = useState("");
  const report = useMutation({
    mutationFn: (id: string) =>
      unwrap(
        api.POST("/api/v1/organizations/{organizationId}/business/reviews/{reviewId}/reports", {
          params: { path: { organizationId: studio.organizationId, reviewId: id } },
          body: { reason, note: note.trim() || null },
        }),
      ),
    onSuccess: async () => {
      toast.show({ tone: "success", icon: "check", message: "הדיווח נשלח. צוות ProMarket יחליט תוך 3 ימים." });
      await queryClient.invalidateQueries({ queryKey: reviewsKey(studio.organizationId) });
      close();
    },
  });
  const close = () => {
    report.reset();
    setNote("");
    setReason("abuse");
    onClose();
  };

  return (
    <Dialog
      open={review !== null}
      onClose={close}
      title="דיווח על ביקורת"
      description="הביקורת נשארת גלויה עד ההחלטה, אלא אם יש בה פרטים אישיים. אי אפשר לערוך או למחוק ביקורת."
      actions={
        <>
          <Button variant="secondary" onClick={close}>
            ביטול
          </Button>
          <Button loading={report.isPending} onClick={() => review && report.mutate(review.id)}>
            שליחת הדיווח
          </Button>
        </>
      }
    >
      <Field label="סיבת הדיווח" required>
        <Select value={reason} onChange={(event) => setReason(event.target.value as ReportReason)}>
          {reportReasons.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="פרטים לצוות" help="עד 500 תווים. לא מתפרסם.">
        <Textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} rows={3} />
      </Field>
      {report.isError && (
        <Banner tone="danger" icon="info">
          {errorMessage(report.error, "לא הצלחנו לשלוח את הדיווח. נסו שוב.")}
        </Banner>
      )}
    </Dialog>
  );
}
