import { useState } from "react";
import { Link } from "react-router";
import { Chip, Icon } from "../../shared/design-system";
import { FavoriteButton } from "../favorites/FavoriteButton";
import { yearsText } from "../business/publicBusiness";
import { Stars } from "../reviews/Stars";
import { priceFromText, ratingText, responseText, type DirectoryEntry } from "./directory";
import styles from "./directory.module.css";

/**
 * One professional in the results (docs/51 section 2.1 step 2): the first picture of work, name, verified mark,
 * trades, cities, rating from published reviews (M-8), the usual reply time (M-5), years in business and the starting price. The whole card
 * is one link to the business page `/p/<slug>`. Business text reaches the page as React text nodes only.
 */
export function BusinessCard({ entry }: { entry: DirectoryEntry }) {
  const rating = ratingText(entry);
  const years = yearsText(entry.yearsInBusiness);
  const price = priceFromText(entry.priceFromIls);
  const response = responseText(entry.responseMinutes);
  // A picture that fails to load (an expired link, a local store without the bytes) falls back to the initial.
  const [broken, setBroken] = useState(false);

  return (
    <article className={styles.card}>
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
        </h2>
        <div className={styles.chips}>
          {entry.verified && <Chip tone="success">עסק מאומת</Chip>}
          {entry.openNow !== null && (
            <Chip tone={entry.openNow ? "success" : "neutral"}>{entry.openNow ? "פתוח עכשיו" : "סגור כרגע"}</Chip>
          )}
          {entry.emergency && <Chip tone="warning">שירות חירום 24/7</Chip>}
          {entry.trades.map((trade) => (
            <Chip key={trade.id} tone="brand" plain>
              {trade.name}
            </Chip>
          ))}
        </div>
        <p className={styles.rating}>
          {rating && entry.ratingAverage !== null ? (
            <>
              <Stars score={entry.ratingAverage} size="sm" />
              <span>{rating}</span>
            </>
          ) : (
            <>
              <Icon name="star" />
              <span className="tp-muted">עדיין אין ביקורות</span>
            </>
          )}
        </p>
        {entry.summary && (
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
