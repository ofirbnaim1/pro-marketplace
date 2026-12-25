import { BackButton, type BackButtonProps } from "./BackButton";
import styles from "./BackRow.module.css";

/** The back arrow on its own line at the top of a screen that has no top bar of its own (sign-in, 404, statements). */
export function BackRow(props: BackButtonProps) {
  return (
    <div className={styles.row}>
      <BackButton {...props} />
    </div>
  );
}
