import { Link, useNavigate } from "react-router";
import { Banner, Button, ButtonLink, Icon, Skeleton } from "../../shared/design-system";
import { keepPhotos, saveDraft } from "../inquiries/inquiries";
import { Stars } from "../reviews/Stars";
import {
  priceFromText,
  responseText,
  searchPath,
  useDirectory,
  type City,
  type DirectoryEntry,
  type Trade,
} from "./directory";
import type { IntakeAnswer } from "./intake";
import styles from "./intake.module.css";

// The answer's professionals, loaded only after the customer asks (it keeps the home's first screen small).
/** The first three professionals of the ranked directory for the trade and city, with why each fits. */
export function IntakeMatches({
  answer,
  trade,
  city,
  files,
}: {
  answer: IntakeAnswer;
  trade: Trade;
  city: City | null;
  files: File[];
}) {
  const navigate = useNavigate();
  const directory = useDirectory({ trade: trade.slug, city: city?.slug ?? "", q: "", minRating: null });
  const items = directory.data?.pages[0]?.items.slice(0, 3) ?? [];
  const where = city ? `ב${city.name}` : "בשרון";
  const all = searchPath({ trade: trade.slug, city: city?.slug ?? "", q: "", minRating: null });

  function contact(entry: DirectoryEntry) {
    saveDraft(entry.slug, {
      tradeId: trade.id,
      cityId: city?.id,
      description: answer.text,
      urgency: answer.urgency,
    });
    keepPhotos(entry.slug, files);
    void navigate(`/p/${entry.slug}/contact`);
  }

  if (directory.isPending) {
    return (
      <div className={styles.pros} aria-busy="true">
        <Skeleton height={96} />
        <Skeleton height={96} />
      </div>
    );
  }
  if (directory.isError) {
    return (
      <Banner tone="warning" icon="info">
        בעלי המקצוע לא נטענו. נסו שוב, או <Link to={all}>עברו לחיפוש המלא</Link>.
      </Banner>
    );
  }
  if (items.length === 0) {
    return (
      <p className={styles.none}>
        עדיין אין בעלי מקצוע ב{trade.name} {where}.{" "}
        {city && <Link to={searchPath({ trade: trade.slug, city: "", q: "", minRating: null })}>לכל השרון</Link>}
      </p>
    );
  }

  return (
    <>
      <ul className={styles.pros} aria-label={`בעלי מקצוע ב${trade.name} ${where}`}>
        {items.map((entry) => (
          <li key={entry.slug} className={styles.pro}>
            <span className={styles.avatar} aria-hidden="true">
              {entry.coverUrl ? <img src={entry.coverUrl} alt="" loading="lazy" /> : entry.displayName.charAt(0)}
            </span>
            <div className={styles.proBody}>
              <h3 className={styles.proName}>
                <Link to={`/p/${entry.slug}`}>
                  <bdi>{entry.displayName}</bdi>
                </Link>
              </h3>
              {entry.ratingAverage !== null && entry.ratingCount > 0 && (
                <p className={styles.proRating}>
                  <Stars score={entry.ratingAverage} size="sm" />
                  <span>{entry.ratingAverage.toFixed(1)}</span>
                </p>
              )}
              <p className={styles.why}>
                <strong>למה כדאי: </strong>
                {whyThisPro(entry, city)}
              </p>
            </div>
            <Button type="button" size="sm" onClick={() => contact(entry)} aria-label={`פנייה ל${entry.displayName}`}>
              פנייה
            </Button>
          </li>
        ))}
      </ul>
      <p className={styles.handoff}>
        <Icon name="check" />
        בטופס הפנייה כבר יחכו התיאור{files.length > 0 ? ", התמונות" : ""} והדחיפות. אתם רק שולחים.
      </p>
      <ButtonLink to={all} variant="secondary" size="sm" className={styles.allLink}>
        לכל בעלי המקצוע ב{trade.name} {where}
      </ButtonLink>
    </>
  );
}

/** Up to two reasons, from the business's public facts, most telling first. */
export function whyThisPro(entry: DirectoryEntry, city: City | null): string {
  const reasons: string[] = [];
  if (entry.responseMinutes !== null && entry.responseMinutes <= 120)
    reasons.push(responseText(entry.responseMinutes)!);
  if (entry.ratingAverage !== null && entry.ratingCount > 0) {
    reasons.push(
      `דירוג ${entry.ratingAverage.toFixed(1)} מ־${entry.ratingCount === 1 ? "ביקורת אחת" : `${entry.ratingCount} ביקורות`}`,
    );
  }
  if (entry.verified) reasons.push("עסק מאומת");
  if (city && entry.cities.some((c) => c.id === city.id)) reasons.push(`עובד ב${city.name}`);
  const price = priceFromText(entry.priceFromIls);
  if (price) reasons.push(price);
  return reasons.length > 0 ? reasons.slice(0, 2).join(" · ") : "מופיע ראשון בדירוג שלנו לתחום";
}
