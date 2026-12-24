import { useState } from "react";
import { Link } from "react-router";
import { Chip, Icon } from "../../shared/design-system";
import { yearsText } from "../business/publicBusiness";
import { priceFromText, ratingText, type DirectoryEntry } from "./directory";
import styles from "./directory.module.css";

/**
 * One professional in the results (docs/51 section 2.1 step 2): the first picture of work, name, verified mark,
 * trades, cities, rating (a placeholder until reviews, M-8), years in business and the starting price. The whole card
 * is one link to the business page `/p/<slug>`. Business text reaches the page as React text nodes only.
 */
export function BusinessCard({ entry }: { entry: DirectoryEntry }) {
  const rating = ratingText(entry);
  const years = yearsText(entry.yearsInBusiness);
  const price = priceFromText(entry.priceFromIls);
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
      <div className={styles.cardBody}>
        <h2 className={styles.cardTitle}>
          <Link to={`/p/${entry.slug}`} className={styles.cardLink}>
            <bdi>{entry.displayName}</bdi>
          </Link>
        </h2>
        <div className={styles.chips}>
          {entry.verified && <Chip tone="success">עסק מאומת</Chip>}
          {entry.trades.map((trade) => (
            <Chip key={trade.id} tone="brand" plain>
              {trade.name}
            </Chip>
          ))}
        </div>
        <p className={styles.rating}>
          <Icon name="star" />
          {rating ? <span>{rating}</span> : <span className="tp-muted">עדיין אין ביקורות</span>}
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
          {years && <li>{years}</li>}
          {price && <li className={styles.price}>{price}</li>}
        </ul>
      </div>
    </article>
  );
}
