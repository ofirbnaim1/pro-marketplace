import { useState } from "react";
import { Link } from "react-router";
import { Chip, Icon } from "../../shared/design-system";
import { FavoriteButton } from "../favorites/FavoriteButton";
import { yearsText } from "../business/publicBusiness";
import { Stars } from "../reviews/Stars";
import { priceFromText, ratingText, responseText, type DirectoryEntry } from "./directory";
import styles from "./directory.module.css";
import type { ViewMode } from "./viewMode";

/**
 * One professional in the results (docs/51 section 2.1 step 2): the first picture of work, name, verified mark,
 * trades, cities, rating from published reviews (M-8), the usual reply time (M-5), years in business and the starting
 * price. `grid` is the card with a wide picture, `list` the compact row with a small one (the customer's choice, kept
 * in the browser). The whole card is one link to the business page `/p/<slug>`. Business text reaches the page as React
 * text nodes only.
 */
export function BusinessCard({ entry, layout = "grid" }: { entry: DirectoryEntry; layout?: ViewMode }) {
  const rating = ratingText(entry);
  const years = yearsText(entry.yearsInBusiness);
  const price = priceFromText(entry.priceFromIls);
  const response = responseText(entry.responseMinutes);
  const list = layout === "list";
  // A picture that fails to load (an expired link, a local store without the bytes) falls back to the initial.
  const [broken, setBroken] = useState(false);

  return (
    <article className={list ? `${styles.card} ${styles.cardRow}` : styles.card} data-layout={layout}>
      <div className={styles.cover} aria-hidden="true">
        {entry.coverUrl && !broken ? (
          <img src={entry.coverUrl} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />
        ) : (
          <span className={styles.coverInitial}>{entry.displayName.charAt(0)}</span>
        )}
      </div>
      <FavoriteButton slug={entry.slug} displayName={entry.displayName} variant="icon" className={styles.cardHeart} />
      <div className={styles.cardBody}>
        <h2 className={styles.cardTitle}>
          <Link to={`/p/${entry.slug}`} className={styles.cardLink}>
            <bdi>{entry.displayName}</bdi>
          </Link>
          {entry.verified && <span className={styles.verified}>מאומת</span>}
        </h2>
        <p className={styles.tradeLine}>{entry.trades.map((trade) => trade.name).join(" · ")}</p>
        {(entry.openNow !== null || entry.emergency || entry.licenceLabel) && (
          <div className={styles.chips}>
            {entry.licenceLabel && <Chip tone="success">מורשה · {entry.licenceLabel}</Chip>}
            {entry.openNow !== null && (
              <Chip tone={entry.openNow ? "success" : "neutral"}>{entry.openNow ? "פתוח עכשיו" : "סגור כרגע"}</Chip>
            )}
            {entry.emergency && <Chip tone="warning">שירות חירום 24/7</Chip>}
          </div>
        )}
        <p className={styles.rating}>
          {rating && entry.ratingAverage !== null ? (
            <>
              <Stars score={entry.ratingAverage} size="sm" />
              <span>{rating}</span>
            </>
          ) : (
            <>
              <Icon name="star" />
              <span className="tp-muted">אין עדיין ביקורות</span>
            </>
          )}
        </p>
        {!list && entry.summary && (
          <p className={styles.summary}>
            <bdi>{entry.summary}</bdi>
          </p>
        )}
        <ul className={styles.facts}>
          {entry.cities.length > 0 && (
            <li>
              <Icon name="map-pin" />
              {entry.cities.map((city) => city.name).join(", ")}
            </li>
          )}
          {response && (
            <li>
              <Icon name="clock" />
              {response}
            </li>
          )}
          {years && <li>{years}</li>}
          {price && <li className={styles.price}>{price}</li>}
        </ul>
      </div>
    </article>
  );
}

/** The card's shape while the first page loads, in the layout the customer chose. */
export function BusinessCardSkeleton({ layout }: { layout: ViewMode }) {
  return (
    <div className={layout === "list" ? `${styles.card} ${styles.cardRow}` : styles.card} aria-hidden="true">
      <div className={`${styles.cover} tp-skeleton`} />
      <div className={styles.cardBody}>
        <div className="tp-skeleton" style={{ height: 20, width: "60%" }} />
        <div className="tp-skeleton" style={{ height: 14, width: "40%" }} />
        <div className="tp-skeleton" style={{ height: 14, width: "75%" }} />
      </div>
    </div>
  );
}
