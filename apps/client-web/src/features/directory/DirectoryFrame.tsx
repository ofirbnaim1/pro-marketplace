import { Outlet, useLocation } from "react-router";
import { DirectoryHeader } from "./DirectoryHeader";
import styles from "./directory.module.css";

/** Where the back arrow goes when there is no earlier page: a contact form returns to its business, the rest to the home page. */
function parentOf(pathname: string): string {
  const contact = /^\/p\/([^/]+)\/contact\/?$/.exec(pathname);
  if (contact) return `/p/${contact[1]}`;
  return pathname === "/r" ? "/me/inquiries" : "/";
}

/**
 * The public pages reached from the directory (a business's page, its contact form, a review link) under the same top
 * bar as the search, with the back arrow, so a visitor always has the way back and home, and to sign in.
 */
export function DirectoryFrame() {
  const { pathname } = useLocation();
  return (
    <div className={styles.shell}>
      <DirectoryHeader back={parentOf(pathname)} />
      <Outlet />
    </div>
  );
}
