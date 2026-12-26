import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { Button, Field, Input, Select, Toggle, cx } from "../../shared/design-system";
import { searchPath, useCities, useTrades, type DirectorySearch } from "./directory";
import styles from "./directory.module.css";

export interface SearchFormProps {
  /** The search the form starts from; empty for the home page. */
  initial?: DirectorySearch;
  /** On the results page: the rating filter too, and a smaller button. */
  withFilters?: boolean;
  className?: string;
}

const empty: DirectorySearch = { trade: "", city: "", q: "", minRating: null };

/**
 * The search for a professional (docs/51 section 3.1): a trade, a city and optional free text. Sending it opens the
 * results page at its address (`/<trade>/<city>`), so a search is a link that can be shared.
 */
export function SearchForm({ initial = empty, withFilters = false, className }: SearchFormProps) {
  const navigate = useNavigate();
  const trades = useTrades();
  const cities = useCities();
  const [trade, setTrade] = useState(initial.trade);
  const [city, setCity] = useState(initial.city);
  const [q, setQ] = useState(initial.q);
  const [topRated, setTopRated] = useState(initial.minRating !== null);

  function submit(event: FormEvent) {
    event.preventDefault();
    void navigate(searchPath({ trade, city, q, minRating: topRated ? 4 : null, sort: initial.sort }));
  }

  return (
    <form role="search" aria-label="חיפוש בעל מקצוע" className={cx(styles.form, className)} onSubmit={submit}>
      <div className={styles.formFields}>
        <Field label="תחום">
          <Select value={trade} onChange={(event) => setTrade(event.target.value)} disabled={trades.isPending}>
            <option value="">כל התחומים</option>
            {trades.data?.items.map((item) => (
              <option key={item.id} value={item.slug}>
                {item.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="עיר">
          <Select value={city} onChange={(event) => setCity(event.target.value)} disabled={cities.isPending}>
            <option value="">כל הערים</option>
            {cities.data?.items.map((item) => (
              <option key={item.id} value={item.slug}>
                {item.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="חיפוש חופשי">
          <Input
            search
            type="search"
            value={q}
            maxLength={60}
            placeholder="שם העסק או סוג העבודה (לא חובה)"
            onChange={(event) => setQ(event.target.value)}
          />
        </Field>
        <Button type="submit" className={styles.submit}>
          חיפוש
        </Button>
      </div>
      {withFilters && (
        <div className={styles.filters}>
          <Toggle
            label="דירוג 4 ומעלה בלבד"
            checked={topRated}
            onChange={(event) => {
              const checked = event.target.checked;
              setTopRated(checked);
              void navigate(searchPath({ ...initial, minRating: checked ? 4 : null }), { replace: true });
            }}
          />
        </div>
      )}
    </form>
  );
}
