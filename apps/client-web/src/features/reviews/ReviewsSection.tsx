import { useMutation } from "@tanstack/react-query";
import { unwrap } from "@promarket/api-client";
import { useState } from "react";
import { useApi } from "../../api/ApiProvider";
import { errorMessage, hasCode } from "../../api/errors";
import { useAuth } from "../../auth/AuthProvider";
import { SignInButtons } from "../../auth/SignInButtons";
import {
  Banner,
  Button,
  Card,
  CardTitle,
  Chip,
  Dialog,
  EmptyState,
  Field,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from "../../shared/design-system";
import { Stars } from "./Stars";
import {
  reportReasons,
  reviewCountText,
  reviewDate,
  scoreParameters,
  scoreText,
  usePublicReviews,
  type PublicReview,
  type Rating,
  type ReportReason,
} from "./reviews";
import styles from "./reviews.module.css";

/** The rating in one line, for the business page's header: "4.5 ★ · 12 ביקורות". */
export function RatingLine({ rating }: { rating: Rating }) {
  if (rating.count === 0 || rating.overall === null) return <p className="tp-muted">עוד אין ביקורות</p>;
  return (
    <p className={styles.who}>
      <strong>{scoreText(rating.overall)}</strong>
      <Stars score={rating.overall} size="sm" />
      <span className="tp-muted">{reviewCountText(rating.count)}</span>
    </p>
  );
}

/**
 * The reviews section of the public business page `/p/<slug>` (docs/55 section 4): the overall score and the four
 * parameters, then the published reviews, newest first, with the business's reply. Good and bad reviews are both
 * shown. Anyone may read; a signed-in visitor may report one (docs/55 section 6).
 */
export function ReviewsSection({ slug }: { slug: string }) {
  const reviews = usePublicReviews(slug);
  const [reporting, setReporting] = useState<PublicReview | null>(null);

  if (reviews.isPending) {
    return (
      <section aria-busy="true" aria-label="ביקורות">
        <Skeleton height={140} />
      </section>
    );
  }
  if (reviews.isError) {
    return (
      <Banner tone="warning" icon="info">
        לא הצלחנו לטעון את הביקורות.
      </Banner>
    );
  }

  const rating = reviews.data.pages[0]!.rating;
  const items = reviews.data.pages.flatMap((page) => page.items);

  return (
    <Card as="section" aria-labelledby="business-reviews">
      <CardTitle id="business-reviews">ביקורות</CardTitle>
      {rating.count === 0 || rating.overall === null ? (
        <EmptyState icon="star" title="עוד אין ביקורות">
          רק לקוחות שהעסק עבד איתם יכולים לכתוב ביקורת.
        </EmptyState>
      ) : (
        <>
          <div className={styles.summary}>
            <div>
              <div className={styles.big}>{scoreText(rating.overall)}</div>
              <Stars score={rating.overall} size="sm" />
              <div className="tp-muted">{reviewCountText(rating.count)}</div>
            </div>
            <dl className={styles.bars}>
              {scoreParameters.map((parameter) => {
                const score = rating[parameter.key];
                return (
                  <div key={parameter.key} className={styles.bar}>
                    <dt>{parameter.label}</dt>
                    <dd className={styles.track} aria-hidden="true">
                      <div className={styles.fill} style={{ width: `${((score ?? 0) / 5) * 100}%` }} />
                    </dd>
                    <dd>{scoreText(score)}</dd>
                  </div>
                );
              })}
            </dl>
          </div>
          <ul className={styles.list}>
            {items.map((review) => (
              <ReviewItem key={review.id} review={review} onReport={() => setReporting(review)} />
            ))}
          </ul>
          {reviews.hasNextPage && (
            <Button
              variant="secondary"
              loading={reviews.isFetchingNextPage}
              onClick={() => void reviews.fetchNextPage()}
            >
              עוד ביקורות
            </Button>
          )}
        </>
      )}
      <ReportDialog slug={slug} review={reporting} onClose={() => setReporting(null)} />
    </Card>
  );
}

function ReviewItem({ review, onReport }: { review: PublicReview; onReport: () => void }) {
  return (
    <li className={styles.review}>
      <div className={styles.reviewHead}>
        <span className={styles.who}>
          <strong>
            <bdi>{review.reviewerName ?? "לקוח/ה לשעבר"}</bdi>
          </strong>
          {review.invited && <Chip plain>בהזמנת העסק</Chip>}
        </span>
        <span className={styles.who}>
          <Stars score={review.scores.overall} size="sm" />
          <span className="tp-muted">{reviewDate(review.createdAt)}</span>
        </span>
      </div>
      {review.text && (
        <p className={styles.text}>
          <bdi>{review.text}</bdi>
        </p>
      )}
      {review.reply && (
        <p className={styles.reply}>
          <strong>תגובת העסק: </strong>
          <bdi>{review.reply.text}</bdi>
        </p>
      )}
      <Button variant="ghost" size="sm" className={styles.reportButton} onClick={onReport}>
        דיווח על הביקורת
      </Button>
    </li>
  );
}

function ReportDialog({ slug, review, onClose }: { slug: string; review: PublicReview | null; onClose: () => void }) {
  const api = useApi();
  const toast = useToast();
  const { isSignedIn } = useAuth();
  const [reason, setReason] = useState<ReportReason>("abuse");
  const [note, setNote] = useState("");
  const report = useMutation({
    mutationFn: (id: string) =>
      unwrap(
        api.POST("/api/v1/businesses/{slug}/reviews/{reviewId}/reports", {
          params: { path: { slug, reviewId: id } },
          body: { reason, note: note.trim() || null },
        }),
      ),
    onSuccess: () => {
      toast.show({ tone: "success", icon: "check", message: "תודה. צוות ProMarket יבדוק את הדיווח תוך 3 ימים." });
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
      description="הביקורת נשארת גלויה עד שצוות ProMarket מחליט, אלא אם יש בה פרטים אישיים."
      actions={
        isSignedIn ? (
          <>
            <Button variant="secondary" onClick={close}>
              ביטול
            </Button>
            <Button loading={report.isPending} onClick={() => review && report.mutate(review.id)}>
              שליחת הדיווח
            </Button>
          </>
        ) : undefined
      }
    >
      {isSignedIn ? (
        <>
          <Field label="מה הבעיה?" required>
            <Select value={reason} onChange={(event) => setReason(event.target.value as ReportReason)}>
              {reportReasons.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="פרטים נוספים" help="עד 500 תווים">
            <Textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} rows={3} />
          </Field>
          {report.isError && (
            <Banner tone="danger" icon="info">
              {hasCode(report.error, "review.already_reported")
                ? "כבר דיווחת על הביקורת הזו, והדיווח בבדיקה."
                : errorMessage(report.error, "לא הצלחנו לשלוח את הדיווח. נסו שוב.")}
            </Banner>
          )}
        </>
      ) : (
        <>
          <p>כדי לדווח צריך להתחבר.</p>
          <SignInButtons returnTo={`/p/${slug}`} />
        </>
      )}
    </Dialog>
  );
}
