import { Outlet } from "react-router";
import { DirectoryHeader } from "./DirectoryHeader";
import styles from "./directory.module.css";

/**
 * The public pages reached from the directory (a business's page, its contact form, a review link) under the same top
 * bar as the search, so a visitor always has the way home and to sign in.
 */
export function DirectoryFrame() {
  return (
    <div className={styles.shell}>
      <DirectoryHeader />
      <Outlet />
    </div>
  );
}
