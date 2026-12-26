import { DirectoryHeader } from "./DirectoryHeader";
import { ProblemIntake } from "./ProblemIntake";
import { SearchPanel } from "./SearchPanel";
import styles from "./directory.module.css";

/**
 * The visitor's home, `/` (docs/51 section 3.1): "what happened?" first (the customer describes the problem and gets
 * matching rated professionals), then the classic search by trade and city. No sign-in: a customer signs in only
 * when sending an inquiry (docs/56).
 */
export function SearchHome() {
  return (
    <div className={styles.shell}>
      <DirectoryHeader />
      <main className={`tp-page ${styles.page}`}>
        <ProblemIntake />
        <h2 className={styles.sectionTitle}>או חיפוש לפי תחום ועיר</h2>
        <SearchPanel />
      </main>
    </div>
  );
}
