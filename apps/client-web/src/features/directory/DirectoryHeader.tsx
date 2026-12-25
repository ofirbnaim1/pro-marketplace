import { Link } from "react-router";
import { ButtonLink } from "../../shared/design-system";
import { useAuth } from "../../auth/AuthProvider";
import { BrandMark } from "../../shared/BrandMark";
import styles from "./directory.module.css";

/**
 * The public pages' top bar: the name home, how it works (LEGAL-1), the professionals' page (MKT-1) for a visitor, and sign-in for a visitor
 * or the account for a signed-in customer.
 */
export function DirectoryHeader() {
  const { isSignedIn } = useAuth();
  return (
    <header className={styles.topBar}>
      <Link to="/" className={styles.brand} aria-label="ProMarket, לדף הבית">
        <BrandMark />
        <span>ProMarket</span>
      </Link>
      <nav className={styles.topLinks} aria-label="קישורים">
        <ButtonLink to="/how-it-works" variant="ghost" size="sm" className={styles.howLink}>
          איך זה עובד
        </ButtonLink>
        {isSignedIn ? (
          <ButtonLink to="/me" variant="ghost" size="sm" icon="user">
            החשבון שלי
          </ButtonLink>
        ) : (
          <>
            <ButtonLink to="/pros" variant="ghost" size="sm">
              לבעלי מקצוע
            </ButtonLink>
            <ButtonLink to="/login" variant="ghost" size="sm" icon="user">
              כניסה
            </ButtonLink>
          </>
        )}
      </nav>
    </header>
  );
}
