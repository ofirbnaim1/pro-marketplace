import { useEffect } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { Button, ButtonLink, EmptyState, Icon, Segmented, Select } from "../../shared/design-system";
import { useMediaQuery } from "../../shared/useMediaQuery";
import { BusinessCard, BusinessCardSkeleton } from "./BusinessCard";
import { DirectoryHeader } from "./DirectoryHeader";
import {
  isPlaceSlug,
  isDirectorySort,
  isUnknownPlace,
  searchPath,
  sortOptions,
  priceSummaryLine,
  resultsTitle,
  useDirectory,
  type DirectorySearch,
  type DirectorySort,
} from "./directory";
import { SearchForm } from "./SearchForm";
import { useViewMode, type ViewMode } from "./viewMode";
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
    sort: isDirectorySort(query.get("sort")) ? (query.get("sort") as DirectorySort) : "recommended",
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
  const navigate = useNavigate();
  const phone = useMediaQuery("(max-width: 719px)");
  const [view, setView] = useViewMode(phone);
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
      <DirectoryHeader back="/" />
      <main className={`tp-page ${styles.page}`}>
        <header className={styles.resultsHead}>
          <h1 className={styles.resultsTitle}>{title}</h1>
          {search.q.trim() && (
            <p className="tp-muted">
              תוצאות עבור ״<bdi>{search.q.trim()}</bdi>״
            </p>
          )}
          {prices && <p className={`tp-muted ${styles.priceSummary}`}>{prices}</p>}
        </header>
        <details className={styles.refine} open={!phone}>
          <summary>שינוי החיפוש</summary>
          <SearchForm initial={search} withFilters className={styles.panel} />
        </details>

        {directory.isPending ? (
          <ResultsSkeleton />
        ) : directory.isError ? (
          <EmptyState
            icon="info"
            title="התוצאות לא נטענו"
            action={
              <Button variant="secondary" onClick={() => void directory.refetch()}>
                נסו שוב
              </Button>
            }
          >
            בדקו שיש חיבור לאינטרנט ונסו שוב.
          </EmptyState>
        ) : items.length === 0 ? (
          <EmptyState
            icon="wrench"
            title="אין תוצאות לחיפוש הזה"
            action={
              <ButtonLink to="/" variant="secondary">
                חיפוש חדש
              </ButtonLink>
            }
          >
            נסו עיר או תחום אחרים, או חפשו בלי מילות חיפוש.
          </EmptyState>
        ) : (
          <>
            <div className={styles.toolbar}>
              <p className={styles.count} role="status">
                {countText(items.length, directory.hasNextPage)}
              </p>
              <div className={styles.toolbarEnd}>
                <label className="tp-sr-only" htmlFor="results-sort">
                  מיון
                </label>
                <Select
                  id="results-sort"
                  className={styles.sortSelect}
                  value={search.sort ?? "recommended"}
                  onChange={(event) =>
                    void navigate(searchPath({ ...search, sort: event.target.value as DirectorySort }), {
                      replace: true,
                    })
                  }
                >
                  {sortOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
                <ViewToggle view={view} onChange={setView} />
              </div>
            </div>
            <ul
              className={view === "list" ? `${styles.results} ${styles.resultsList}` : styles.results}
              aria-label="בעלי מקצוע"
              aria-busy={directory.isFetchingNextPage}
            >
              {items.map((entry) => (
                <li key={entry.slug}>
                  <BusinessCard entry={entry} layout={view} />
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
                עוד בעלי מקצוע
              </Button>
            )}
          </>
        )}
      </main>
    </div>
  );
}

/** "נמצא בעל מקצוע אחד", "נמצאו 7 בעלי מקצוע"; with more pages to load, how many are shown so far. */
export function countText(count: number, more: boolean): string {
  if (more) return `מוצגים ${count} בעלי מקצוע`;
  return count === 1 ? "נמצא בעל מקצוע אחד" : `נמצאו ${count} בעלי מקצוע`;
}

/** Cards or list; the choice is kept in the browser. */
function ViewToggle({ view, onChange }: { view: ViewMode; onChange: (view: ViewMode) => void }) {
  return (
    <Segmented
      label="תצוגה"
      value={view}
      onChange={onChange}
      options={[
        {
          value: "grid",
          label: (
            <>
              <Icon name="grid" />
              <span className="tp-sr-only">כרטיסיות</span>
            </>
          ),
        },
        {
          value: "list",
          label: (
            <>
              <Icon name="list" />
              <span className="tp-sr-only">רשימה</span>
            </>
          ),
        },
      ]}
    />
  );
}

function ResultsSkeleton() {
  const [view] = useViewMode(useMediaQuery("(max-width: 719px)"));
  return (
    <div
      className={view === "list" ? `${styles.results} ${styles.resultsList}` : styles.results}
      aria-busy="true"
      aria-label="טוען תוצאות"
    >
      {[0, 1, 2, 3].map((index) => (
        <BusinessCardSkeleton key={index} layout={view} />
      ))}
    </div>
  );
}

/** A trade or a city that does not exist (the API answers 404 for either). */
function PlaceNotFound() {
  return (
    <div className={styles.shell}>
      <DirectoryHeader back="/" />
      <main className="tp-page tp-page--center">
        <EmptyState
          icon="info"
          title="הדף לא נמצא"
          titleAs="h1"
          action={
            <ButtonLink to="/" variant="secondary">
              חיפוש בעל מקצוע
            </ButtonLink>
          }
        >
          הקישור לא תקין, או שהתחום או העיר עוד לא באתר.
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
