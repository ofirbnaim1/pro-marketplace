import { useId } from "react";
import { Icon } from "../../shared/design-system";
import styles from "./reviews.module.css";

/** A score as five stars, read out as "4 מתוך 5". */
export function Stars({ score, size = "md" }: { score: number; size?: "sm" | "md" }) {
  const full = Math.round(score);
  return (
    <span
      className={`${styles.stars} ${size === "sm" ? styles.starsSmall : ""}`}
      role="img"
      aria-label={`${score} מתוך 5`}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <Icon key={n} name="star" className={n <= full ? styles.starOn : styles.starOff} />
      ))}
    </span>
  );
}

/** One parameter's score as five radio buttons; the arrows move between them, as any radio group. */
export function StarInput({
  label,
  value,
  onChange,
  error,
}: {
  label: string;
  value: number | null;
  onChange: (value: number) => void;
  error?: boolean;
}) {
  const name = useId();
  return (
    <fieldset className={`${styles.starInput} ${error ? styles.starInputInvalid : ""}`}>
      <legend className={styles.starLegend}>{label}</legend>
      <div className={styles.starChoices}>
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className={styles.starChoice}>
            <input
              type="radio"
              name={name}
              value={n}
              checked={value === n}
              onChange={() => onChange(n)}
              className="tp-sr-only"
              aria-label={`${n} מתוך 5`}
            />
            <Icon name="star" className={value !== null && n <= value ? styles.starOn : styles.starOff} />
          </label>
        ))}
      </div>
    </fieldset>
  );
}
