import { Button, ButtonLink, EmptyState, Skeleton } from "../../shared/design-system";
import { BusinessCard } from "../directory/BusinessCard";
import directoryStyles from "../directory/directory.module.css";
import { useFavorites } from "./favorites";
import styles from "./favorites.module.css";

/**
 * "העסקים ששמרתי", `/me/favorites` (task FAV-1): the businesses the customer saved that are still listed, newest saved
 * first, each a directory card with its heart so it can be removed. A business that left the directory stays saved and
 * comes back with its listing.
 */
export function FavoritesScreen() {
  const favorites = useFavorites();
  return (
    <main className={`tp-page tp-page--tabbar ${styles.screen}`}>
      <header>
        <h1 className={styles.title}>העסקים ששמרתי</h1>
        <p className="tp-muted">בעלי מקצוע שסימנתם בלב, כדי לחזור אליהם בקלות.</p>
      </header>
      {favorites.isPending ? (
        <div className={directoryStyles.results} aria-busy="true" aria-label="טוען את הרשימה">
          {[0, 1].map((index) => (
            <Skeleton key={index} height={140} />
          ))}
        </div>
      ) : favorites.isError ? (
        <EmptyState
          icon="info"
          title="לא הצלחנו לטעון את הרשימה"
          action={
            <Button variant="secondary" onClick={() => void favorites.refetch()}>
              נסו שוב
            </Button>
          }
        >
          בדקו את החיבור לאינטרנט ונסו שוב.
        </EmptyState>
      ) : favorites.data.length === 0 ? (
        <EmptyState
          icon="heart"
          title="עוד לא שמרתם עסקים"
          action={
            <ButtonLink to="/" variant="secondary">
              לחיפוש בעל מקצוע
            </ButtonLink>
          }
        >
          לחצו על הלב בכרטיס של עסק או בעמוד שלו, והוא יחכה לכם כאן.
        </EmptyState>
      ) : (
        <ul className={directoryStyles.results} aria-label="עסקים שמורים">
          {favorites.data.map((entry) => (
            <li key={entry.slug}>
              <BusinessCard entry={entry} />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
