import { DirectoryHeader } from "./DirectoryHeader";
import { SearchPanel } from "./SearchPanel";
import styles from "./directory.module.css";

/**
 * The visitor's home, `/` (docs/51 section 3.1): find a rated professional by trade and city. No sign-in: a customer
 * signs in only when sending an inquiry (docs/56).
 */
export function SearchHome() {
  return (
    <div className={styles.shell}>
      <DirectoryHeader />
      <main className={`tp-page ${styles.page}`}>
        <header className={styles.hero}>
          <h1 className={styles.heroTitle}>בעל מקצוע לבית, עם ביקורות אמיתיות</h1>
          <p className={styles.heroLead}>
            רעננה, כפר סבא, הוד השרון והרצליה. בוחרים תחום ועיר, קוראים ביקורות ופונים ישירות. בלי עמלות.
          </p>
        </header>
        <SearchPanel />
      </main>
    </div>
  );
}
