import { useLocation, useNavigate } from "react-router";
import { Icon, cx, useToast } from "../../shared/design-system";
import { useAuth } from "../../auth/AuthProvider";
import { rememberPendingFavorite, useFavoriteSlugs, useSetFavorite } from "./favorites";
import styles from "./favorites.module.css";

export interface FavoriteButtonProps {
  slug: string;
  displayName: string;
  /** `pill`: a labelled button (the business page); `icon`: a round heart (a card). */
  variant?: "pill" | "icon";
  className?: string;
}

/**
 * "שמירה": the heart that saves a business to the customer's list (task FAV-1). A visitor is asked to sign in and the
 * save completes after sign-in (PendingFavorite). The button says what it will do, and what is saved is a toggle.
 */
export function FavoriteButton({ slug, displayName, variant = "pill", className }: FavoriteButtonProps) {
  const { isSignedIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const slugs = useFavoriteSlugs();
  const set = useSetFavorite();
  const saved = Boolean(slugs.data?.includes(slug));

  function toggle() {
    if (!isSignedIn) {
      rememberPendingFavorite(slug);
      void navigate(`/login?returnTo=${encodeURIComponent(location.pathname + location.search)}`);
      return;
    }
    set.mutate(
      { slug, saved: !saved },
      {
        onError: () => toast.show({ tone: "danger", message: "לא הצלחנו לעדכן את הרשימה. נסו שוב." }),
        onSuccess: () => {
          if (!saved) toast.show({ tone: "success", icon: "heart", message: `${displayName} נשמר ברשימה שלך` });
        },
      },
    );
  }

  const label = saved ? `הסרת ${displayName} מהרשימה שלי` : `שמירת ${displayName} ברשימה שלי`;
  return (
    <button
      type="button"
      className={cx(variant === "pill" ? styles.pill : styles.round, saved && styles.saved, className)}
      aria-pressed={saved}
      aria-label={variant === "icon" ? label : undefined}
      onClick={toggle}
    >
      <Icon name="heart" className={styles.heart} />
      {variant === "pill" && (
        <span>
          {saved ? "נשמר" : "שמירה"}
          <span className="tp-sr-only">{` – ${label}`}</span>
        </span>
      )}
    </button>
  );
}
