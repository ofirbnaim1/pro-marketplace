import { useEffect } from "react";
import { useParams, useSearchParams } from "react-router";
import { Button, ButtonLink, EmptyState, Skeleton } from "../../shared/design-system";
import { BusinessCard } from "./BusinessCard";
import { DirectoryHeader } from "./DirectoryHeader";
import {
  isPlaceSlug,
  isUnknownPlace,
  priceSummaryLine,
  resultsTitle,
  useDirectory,
  type DirectorySearch,
} from "./directory";
import { SearchForm } from "./SearchForm";
import styles from "./directory.module.css";

/**
 * The trade and city list (docs/51 section 3.1): `/<trade>/<city>`, a trade's landing list `/<trade>`, or
 * `/search?city=…` without a trade; free text in `q` and the rating filter in `minRating`. Professionals in the
 * ranking of docs/54 section 4, twenty at a time, each linking to its page.
 */
export function ResultsPage() {
  const params = useParams();
  const [query] = useSearchParams();
  const trade = params.trade ?? "";
  const city = params.city ?? query.get("city") ?? "";
  const minRating = Number(query.get("minRating"));
  const search: DirectorySearch = {
    trade,
    city,
    q: query.get("q") ?? "",
    minRating: minRating >= 1 && minRating <= 5 ? minRating : null,
    openNow: query.get("openNow") === "1",
    emergency: query.get("emergency") === "1",
  };

  if ((trade && !isPlaceSlug(trade)) || (city && !isPlaceSlug(city))) return <PlaceNotFound />;
  // The form starts from the address; a new address is a new search, so the form starts again.
  return (
    <Results
      key={`${trade}/${city}/${search.q}/${search.minRating}/${search.openNow}/${search.emergency}`}
      search={search}
    />
  );
}

function Results({ search }: { search: DirectorySearch }) {
  const directory = useDirectory(search);
  const first = directory.data?.pages[0];
  const title = first ? resultsTitle(first.trade, first.city) : "חיפוש בעלי מקצוע";
  useTitle(first ? title : undefined);

  if (directory.isError && isUnknownPlace(directory.error)) return <PlaceNotFound />;
  const items = directory.data?.pages.flatMap((page) => page.items) ?? [];
  // The price line describes the whole trade and city list, so not a free-text or rating-filtered subset.
  const prices =
    first && !search.q.trim() && search.minRating === null && !search.openNow && !search.emergency
      ? priceSummaryLine(first.trade, first.city, items)
      : null;

  return (
    <div className={styles.shell}>
      <DirectoryHeader />
      <main className={`tp-page ${styles.page}`}>
        <header className={styles.resultsHead}>
          <h1 className={styles.resultsTitle}>{title}</h1>
          {search.q.trim() && (
            <p className="tp-muted">
              תוצאות עבור „<bdi>{search.q.trim()}</bdi>”
            </p>
          )}
          {prices && <p className={`tp-muted ${styles.priceSummary}`}>{prices}</p>}
        </header>
        <SearchForm initial={search} withFilters className={styles.panel} />

        {directory.isPending ? (
          <ResultsSkeleton />
        ) : directory.isError ? (
          <EmptyState
            icon="info"
            title="לא הצלחנו לטעון את התוצאות"
            action={
              <Button variant="secondary" onClick={() => void directory.refetch()}>
                נסו שוב
              </Button>
            }
          >
            בדקו את החיבור לאינטרנט ונסו שוב.
          </EmptyState>
        ) : items.length === 0 ? (
          <EmptyState
            icon="wrench"
            title="לא מצאנו בעלי מקצוע שמתאימים לחיפוש"
            action={
              <ButtonLink to="/" variant="secondary">
                לחיפוש חדש
              </ButtonLink>
            }
          >
            נסו עיר אחרת, תחום אחר או חיפוש בלי מילת חיפוש. בעלי מקצוע מצטרפים כל הזמן.
          </EmptyState>
        ) : (
          <>
            <ul className={styles.results} aria-label="בעלי מקצוע" aria-busy={directory.isFetchingNextPage}>
              {items.map((entry) => (
                <li key={entry.slug}>
                  <BusinessCard entry={entry} />
                </li>
              ))}
            </ul>
            {directory.hasNextPage && (
              <Button
                variant="secondary"
                className={styles.more}
                loading={directory.isFetchingNextPage}
                onClick={() => void directory.fetchNextPage()}
              >
                הצגת עוד בעלי מקצוע
              </Button>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function ResultsSkeleton() {
  return (
    <div className={styles.results} aria-busy="true" aria-label="טוען תוצאות">
      {[0, 1, 2].map((index) => (
        <Skeleton key={index} height={140} />
      ))}
    </div>
  );
}

/** A trade or a city that does not exist (the API answers 404 for either). */
function PlaceNotFound() {
  return (
    <div className={styles.shell}>
      <DirectoryHeader />
      <main className="tp-page tp-page--center">
        <EmptyState
          icon="info"
          title="הדף לא נמצא"
          titleAs="h1"
          action={
            <ButtonLink to="/" variant="secondary">
              לחיפוש בעל מקצוע
            </ButtonLink>
          }
        >
          ייתכן שהקישור שגוי, או שהתחום או העיר עוד לא באתר.
        </EmptyState>
      </main>
    </div>
  );
}

/** The tab title is the list's title while it is open. */
function useTitle(title: string | undefined) {
  useEffect(() => {
    if (!title) return;
    const before = document.title;
    document.title = `${title} | ProMarket`;
    return () => {
      document.title = before;
    };
  }, [title]);
}
