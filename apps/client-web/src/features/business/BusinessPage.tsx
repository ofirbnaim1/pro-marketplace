import { useEffect } from "react";
import { useParams } from "react-router";
import { Button, ButtonLink, Card, CardTitle, Chip, EmptyState, Skeleton } from "../../shared/design-system";
import { useMediaQuery } from "../../shared/useMediaQuery";
import { priceFromText } from "../directory/directory";
import {
  isBusinessNotFound,
  isBusinessSlug,
  priceLineText,
  usePublicBusiness,
  yearsText,
  type PublicBusiness,
} from "./publicBusiness";
import { responseText } from "../directory/directory";
import styles from "./business.module.css";
import { RatingLine, ReviewsSection } from "../reviews/ReviewsSection";
import { ReportProblemLink } from "../complaints/ReportProblemLink";
import { FavoriteButton } from "../favorites/FavoriteButton";
import { ContactButtons } from "./ContactButtons";
import { HoursCard, OpenNowChip } from "./HoursCard";

/**
 * A business's public page, `/p/<slug>` (docs/51 section 3, docs/52 section 5, task M-2): its name, trades, service
 * cities, about text, pictures of work and price list, for anyone. Only a published page is served (rule R-1); an
 * unknown or unpublished one is not found. Business-supplied text reaches the page as React text nodes only.
 */
export function BusinessPage() {
  const { slug = "" } = useParams();
  if (!isBusinessSlug(slug)) return <BusinessNotFound />;
  return <Business slug={slug} />;
}

function Business({ slug }: { slug: string }) {
  const business = usePublicBusiness(slug);
  useTitle(business.data?.displayName);

  if (business.isPending) return <BusinessSkeleton />;
  if (business.isError) {
    if (isBusinessNotFound(business.error)) return <BusinessNotFound />;
    return (
      <main className={`tp-page ${styles.page}`}>
        <EmptyState
          icon="info"
          title="דף העסק לא נטען"
          titleAs="h1"
          action={
            <Button variant="secondary" onClick={() => void business.refetch()}>
              נסו שוב
            </Button>
          }
        >
          בדקו שיש חיבור לאינטרנט ונסו שוב.
        </EmptyState>
      </main>
    );
  }
  return <BusinessView business={business.data} />;
}

export function BusinessView({ business }: { business: PublicBusiness }) {
  const phone = useMediaQuery("(max-width: 899px)");
  const years = yearsText(business.yearsInBusiness);
  const lowest = business.priceLines
    .map((line) => line.priceFromIls ?? line.priceToIls)
    .filter((n): n is number => typeof n === "number")
    .sort((a, b) => a - b)[0];
  const price = lowest === undefined ? null : priceFromText(lowest);
  // The same typical reply time the directory card shows (docs/54 section 4), once the business has answered.
  const response = responseText(business.responseMinutes ?? null);
  const hasDetails =
    business.about !== null ||
    business.pictures.length > 0 ||
    business.priceLines.length > 0 ||
    business.hours !== null ||
    business.emergency;

  return (
    <main className={`tp-page ${styles.page}`}>
      <header className={styles.hero}>
        <div className={styles.titleRow}>
          <h1 className={styles.title}>
            <bdi>{business.displayName}</bdi>
          </h1>
          <FavoriteButton slug={business.slug} displayName={business.displayName} />
        </div>
        <div className={styles.chips}>
          {business.verified && <Chip tone="success">עסק מאומת</Chip>}
          <OpenNowChip hours={business.hours} />
          {/* Task TRUST-1: a licence in force, checked by ProMarket's team. */}
          {[...new Set((business.licences ?? []).map((l) => l.licenceType))].map((type) => (
            <Chip key={type} tone="success">
              מורשה · {type}
            </Chip>
          ))}
          {business.emergency && <Chip tone="warning">שירות חירום 24/7</Chip>}
          {business.trades.map((trade) => (
            <Chip key={trade.id} tone="brand" plain>
              {trade.name}
            </Chip>
          ))}
        </div>
        {years && <p className="tp-muted">{years}</p>}
        {response && <p className="tp-muted">{response}</p>}
        <RatingLine rating={business.rating} />
        {/* docs/51 journey 2.1 step 4: the customer contacts this one business (task M-5); the business's own phone
            (task CONTACT-1) sits beside it when its owner switched it on. On a phone the inquiry button is in the fixed bar. */}
        {(!phone || business.phone) && (
          <div className={styles.contact}>
            {!phone && (
              <ButtonLink to={`/p/${business.slug}/contact`} icon="edit">
                שליחת פנייה
              </ButtonLink>
            )}
            {business.phone && (
              <ContactButtons slug={business.slug} displayName={business.displayName} phone={business.phone} />
            )}
          </div>
        )}
        <ReportProblemLink slug={business.slug} />
        <nav className={styles.anchors} aria-label="ניווט בדף">
          {business.about !== null && <a href="#business-about">אודות</a>}
          {business.pictures.length > 0 && <a href="#business-pictures">עבודות</a>}
          {business.priceLines.length > 0 && <a href="#business-prices">מחירון</a>}
          <a href="#business-reviews">ביקורות</a>
        </nav>
      </header>

      {!hasDetails && (
        <EmptyState icon="info" title="העסק עוד לא הוסיף פרטים לדף">
          אפשר לשלוח פנייה גם בלי פרטים נוספים.
        </EmptyState>
      )}

      <div className={styles.columns}>
        <div className={styles.column}>
          {business.about !== null && (
            <section className={styles.section} aria-labelledby="business-about">
              <h2 id="business-about" className="tp-label tp-muted">
                אודות
              </h2>
              <p className={styles.about}>
                <bdi>{business.about}</bdi>
              </p>
            </section>
          )}
          {business.pictures.length > 0 && (
            <section className={styles.section} aria-labelledby="business-pictures">
              <h2 id="business-pictures" className="tp-label tp-muted">
                עבודות
              </h2>
              <ul className={styles.pictures}>
                {business.pictures.map((picture, index) => (
                  <li key={picture.url}>
                    <figure className={styles.picture}>
                      <img
                        src={picture.url}
                        alt={picture.caption?.trim() || `עבודה ${index + 1} של ${business.displayName}`}
                        loading="lazy"
                        decoding="async"
                      />
                      {/* The caption is already the picture's alt text: a screen reader reads it once. */}
                      {picture.caption?.trim() && (
                        <figcaption className="tp-muted" aria-hidden="true">
                          <bdi>{picture.caption}</bdi>
                        </figcaption>
                      )}
                    </figure>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <ReviewsSection slug={business.slug} />
        </div>

        <div className={styles.column}>
          <HoursCard hours={business.hours} emergency={business.emergency} />
          {business.cities.length > 0 && (
            <Card as="section" aria-labelledby="business-cities">
              <CardTitle id="business-cities">אזורי שירות</CardTitle>
              <div className={styles.chips}>
                {business.cities.map((city) => (
                  <Chip key={city.id} plain sunken>
                    {city.name}
                  </Chip>
                ))}
              </div>
            </Card>
          )}
          {business.priceLines.length > 0 && (
            <Card as="section" aria-labelledby="business-prices">
              <CardTitle id="business-prices">מחירון</CardTitle>
              <ul className={styles.prices}>
                {business.priceLines.map((line) => (
                  <li key={line.id} className={styles.priceRow}>
                    <span className={styles.priceLabel}>
                      <bdi>{line.label}</bdi>
                    </span>
                    <strong className={styles.priceValue}>{priceLineText(line)}</strong>
                  </li>
                ))}
              </ul>
              <p className="tp-muted">המחירים כוללים מע״מ.</p>
            </Card>
          )}
        </div>
      </div>

      {/* On a phone the way to contact stays in reach while the page scrolls (Thumbtack, Airbnb: a fixed bar). */}
      {phone && (
        <div className={styles.stickyBar}>
          <div className={styles.stickyInfo}>
            <strong>
              <bdi>{business.displayName}</bdi>
            </strong>
            {price && <span className="tp-muted">{price}</span>}
          </div>
          <ButtonLink to={`/p/${business.slug}/contact`} icon="edit">
            שליחת פנייה
          </ButtonLink>
        </div>
      )}
    </main>
  );
}

function BusinessSkeleton() {
  return (
    <main className={`tp-page ${styles.page}`} aria-busy="true" aria-label="טוענים את דף העסק">
      <Skeleton height={36} width={220} />
      <Skeleton height={24} width={160} />
      <Skeleton height={48} />
      <Skeleton height={160} />
      <Skeleton height={120} />
    </main>
  );
}

/** An unknown slug, or a page that is not published (the API does not tell them apart). */
function BusinessNotFound() {
  return (
    <main className="tp-page tp-page--center">
      <EmptyState
        icon="info"
        title="העסק לא נמצא"
        titleAs="h1"
        action={
          <ButtonLink to="/" variant="secondary">
            לדף הבית
          </ButtonLink>
        }
      >
        הקישור לא תקין, או שדף העסק לא פעיל כרגע.
      </EmptyState>
    </main>
  );
}

/** The tab title is the business's name while its page is open. */
function useTitle(name: string | undefined) {
  useEffect(() => {
    if (!name) return;
    const before = document.title;
    document.title = `${name} | ProMarket`;
    return () => {
      document.title = before;
    };
  }, [name]);
}
