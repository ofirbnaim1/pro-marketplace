import { Link } from "react-router";
import { ButtonLink } from "../../shared/design-system";
import { useAuth } from "../../auth/AuthProvider";
import styles from "./directory.module.css";

/** The public pages' top bar: the name home, and sign-in for a visitor or the account for a signed-in customer. */
export function DirectoryHeader() {
  const { isSignedIn } = useAuth();
  return (
    <header className={styles.topBar}>
      <Link to="/" className={styles.brand} aria-label="ProMarket, לדף הבית">
        <span className={styles.brandMark} aria-hidden="true">
          P
        </span>
        <span>ProMarket</span>
      </Link>
      {isSignedIn ? (
        <ButtonLink to="/profile" variant="ghost" size="sm" icon="user">
          החשבון שלי
        </ButtonLink>
      ) : (
        <ButtonLink to="/login" variant="ghost" size="sm" icon="user">
          כניסה
        </ButtonLink>
      )}
    </header>
  );
}
