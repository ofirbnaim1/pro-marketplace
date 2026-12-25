import type { ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";
import { Button } from "./Button";
import { cx } from "./cx";
import styles from "./PageHeader.module.css";

export interface PageHeaderProps {
  title: ReactNode;
  /** One line above the title: the business or the section. */
  eyebrow?: ReactNode;
  /** One line under the title. */
  description?: ReactNode;
  /**
   * Shows a back arrow ("חזרה"). The string is the page to open when there is no earlier page in this tab (a deep
   * link, a refresh in a new tab); otherwise the arrow goes back in the history, to where the person came from.
   */
  back?: string;
  /** Buttons for the page's main actions, at the end of the row (under the title on a phone). */
  actions?: ReactNode;
  titleAs?: "h1" | "h2";
  className?: string;
}

/** The header every inner screen starts with: the back arrow, the title, and the page's main actions. */
export function PageHeader({
  title,
  eyebrow,
  description,
  back,
  actions,
  titleAs: Title = "h1",
  className,
}: PageHeaderProps) {
  return (
    <header className={cx(styles.head, className)}>
      {back !== undefined && <BackButton fallback={back} />}
      <div className={styles.row}>
        <div className={styles.text}>
          {eyebrow && <span className="tp-eyebrow">{eyebrow}</span>}
          <Title className={styles.title}>{title}</Title>
          {description && <p className="tp-muted">{description}</p>}
        </div>
        {actions && <div className={styles.actions}>{actions}</div>}
      </div>
    </header>
  );
}

/** Goes back in the history when this tab has one, else to the fallback page (replacing the current entry). */
export function BackButton({ fallback, label = "חזרה" }: { fallback: string; label?: string }) {
  const navigate = useNavigate();
  const { key } = useLocation();
  return (
    <Button
      variant="ghost"
      size="sm"
      icon="chevron-right"
      className={styles.back}
      onClick={() => void (key !== "default" ? navigate(-1) : navigate(fallback, { replace: true }))}
    >
      {label}
    </Button>
  );
}
