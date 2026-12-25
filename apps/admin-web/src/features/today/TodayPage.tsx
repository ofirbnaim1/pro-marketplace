import { useQuery } from "@tanstack/react-query";
import { unwrap } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";
import { ButtonLink, Card, EmptyState, Skeleton } from "../../shared/design-system";
import { OnboardingCard } from "../business/OnboardingCard";
import { useStudio } from "../console/studio";
import { inquiriesPermission, useBusinessInquiries, waitingText } from "../inquiries/inquiries";
import { reviewCountText, scoreText, stars } from "../reviews/reviewText";
import styles from "./today.module.css";

const reviewsPermission = "marketplace.reviews.reply";

/**
 * `/o/:slug/today`: the professional's dashboard. At the top, the next action (conversations waiting for a reply, the
 * same number as the menu's badge and the inbox headline) and how the business is rated; then the onboarding checklist
 * until the page is in the directory (docs/51 section 3.2). Kept so the route, the console's home and the bundle
 * budget (package.json `bundleBudget.screens`) resolve.
 */
export function TodayPage() {
  const studio = useStudio();
  const showsInquiries = studio.can(inquiriesPermission);
  const showsReviews = studio.can(reviewsPermission);
  return (
    <>
      <header>
        <span className="tp-eyebrow">
          <bdi>{studio.displayName}</bdi>
        </span>
        <h1>לוח הבקרה</h1>
      </header>
      {(showsInquiries || showsReviews) && (
        <div className={styles.grid}>
          {showsInquiries && <NextAction />}
          {showsReviews && <Standing />}
        </div>
      )}
      <OnboardingCard />
      {studio.can("marketplace.page.edit") ? (
        <div className="tp-row">
          <ButtonLink to={`/o/${studio.slug}/business`} icon="edit" variant="secondary">
            עריכת דף העסק
          </ButtonLink>
        </div>
      ) : (
        !showsInquiries &&
        !showsReviews && (
          <EmptyState title="ברוכים הבאים" icon="home">
            אפשר לנהל את הלקוחות, הצוות וההגדרות מהתפריט.
          </EmptyState>
        )
      )}
    </>
  );
}

/** The hero: how many customers wait for an answer, and the one button that opens them. */
function NextAction() {
  const studio = useStudio();
  const inquiries = useBusinessInquiries(studio.organizationId);
  if (inquiries.isPending) return <Skeleton height={140} />;
  // A failed read leaves the card out: the dashboard is a guide, not a gate.
  if (inquiries.isError) return null;
  const waiting = inquiries.data.unreadConversations;
  return (
    <Card as="section" aria-labelledby="next-action" className={styles.card}>
      <span className="tp-eyebrow" id="next-action">
        הצעד הבא
      </span>
      {waiting > 0 ? (
        <>
          <p className={styles.big}>{waitingText(waiting)}</p>
          <p className="tp-muted">לקוחות בוחרים לרוב את מי שעונה ראשון.</p>
          <ButtonLink to={`/o/${studio.slug}/inquiries`} icon="mail">
            לתיבת הפניות
          </ButtonLink>
        </>
      ) : (
        <>
          <p className={styles.big}>אין פניות שמחכות לתשובה</p>
          <p className="tp-muted">כשלקוח ישלח פנייה מהעמוד של העסק, היא תופיע כאן ותקבלו התראה.</p>
          <ButtonLink to={`/o/${studio.slug}/inquiries`} variant="secondary">
            לתיבת הפניות
          </ButtonLink>
        </>
      )}
    </Card>
  );
}

/** The business's rating from its published reviews, and how many reviews still wait for a public reply. */
function Standing() {
  const api = useApi();
  const studio = useStudio();
  const reviews = useQuery({
    queryKey: ["business-reviews-summary", studio.organizationId],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/organizations/{organizationId}/business/reviews", {
          params: { path: { organizationId: studio.organizationId }, query: {} },
        }),
      ),
  });
  if (reviews.isPending) return <Skeleton height={140} />;
  if (reviews.isError) return null;
  const { rating, items } = reviews.data;
  const unanswered = items.filter((review) => !review.reply && review.status !== "hidden_by_operator").length;
  return (
    <Card as="section" aria-labelledby="standing" className={styles.card}>
      <span className="tp-eyebrow" id="standing">
        הדירוג שלכם
      </span>
      {rating.count === 0 ? (
        <>
          <p className={styles.big}>עוד אין ביקורות</p>
          <p className="tp-muted">שלחו בקשת ביקורת ללקוחות שעבדתם איתם.</p>
        </>
      ) : (
        <>
          <p className={styles.big}>
            {scoreText(rating.overall)}{" "}
            <span className={styles.stars} aria-hidden="true">
              {stars(rating.overall ?? 0)}
            </span>
          </p>
          <p className="tp-muted">
            {reviewCountText(rating.count)}
            {unanswered > 0 &&
              ` · ${unanswered === 1 ? "ביקורת אחת ממתינה לתגובה" : `${unanswered} ביקורות ממתינות לתגובה`}`}
          </p>
        </>
      )}
      <ButtonLink to={`/o/${studio.slug}/reviews`} variant="secondary" icon="star">
        לביקורות
      </ButtonLink>
    </Card>
  );
}
