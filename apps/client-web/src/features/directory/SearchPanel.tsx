import { Link } from "react-router";
import { Card, CardTitle } from "../../shared/design-system";
import { searchPath, useCities, useDirectoryCounts, useTrades } from "./directory";
import { SearchForm } from "./SearchForm";
import styles from "./directory.module.css";

/**
 * The home page's search (docs/51 section 3.1): the form, then the launch area's trades as tiles with how many
 * professionals each has, and the cities as quick links. Used by the visitor's home and the signed-in home alike.
 */
export function SearchPanel() {
  const trades = useTrades();
  const cities = useCities();
  const counts = useDirectoryCounts();
  const perTrade = new Map<string, number>();
  for (const count of counts.data?.items ?? []) {
    perTrade.set(count.trade, (perTrade.get(count.trade) ?? 0) + count.businesses);
  }

  return (
    <div className={styles.panelStack}>
      <Card tone="base" className={styles.panel}>
        <SearchForm />
      </Card>

      {trades.data && trades.data.items.length > 0 && (
        <section aria-labelledby="home-trades" className={styles.section}>
          <h2 id="home-trades" className={styles.sectionTitle}>
            תחומים באזור השרון
          </h2>
          <ul className={styles.tiles}>
            {trades.data.items.map((trade) => {
              const count = perTrade.get(trade.slug);
              return (
                <li key={trade.id}>
                  <Link
                    to={searchPath({ trade: trade.slug, city: "", q: "", minRating: null })}
                    className={styles.tile}
                  >
                    <strong>{trade.name}</strong>
                    <span className="tp-muted">
                      {count === undefined
                        ? counts.isPending
                          ? " "
                          : "בקרוב"
                        : count === 1
                          ? "בעל מקצוע אחד"
                          : `${count} בעלי מקצוע`}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {cities.data && cities.data.items.length > 0 && (
        <Card as="section" aria-labelledby="home-cities">
          <CardTitle id="home-cities">ערים</CardTitle>
          <ul className={styles.cityLinks}>
            {cities.data.items.map((city) => (
              <li key={city.id}>
                <Link to={searchPath({ trade: "", city: city.slug, q: "", minRating: null })}>{city.name}</Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
