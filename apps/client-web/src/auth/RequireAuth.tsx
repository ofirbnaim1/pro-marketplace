import { Navigate, Outlet, useLocation } from "react-router";
import { useStudioPath } from "../app/studioPath";
import { SearchHome } from "../features/directory/lazyPages";
import { PublicStudioPage } from "../features/public/lazyPages";
import { useAuth } from "./AuthProvider";

/**
 * Renders the child routes when signed in; otherwise sends the visitor to `/login`, remembering where they were. The
 * front page `/` is the search for a professional instead, open to anyone (docs/51 section 3.1, M-3); a studio's own
 * app shows its public page there (docs/37 section 4.1).
 */
export function RequireAuth() {
  const { isSignedIn } = useAuth();
  const location = useLocation();
  const studioPath = useStudioPath();
  if (isSignedIn) return <Outlet />;
  if (studioPath && location.pathname === "/") return <PublicStudioPage />;
  if (location.pathname === "/") return <SearchHome />;
  // The fragment is dropped on purpose: it can hold an invitation token (docs/26 section 5.3).
  const returnTo = location.pathname + location.search;
  return <Navigate to={returnTo === "/" ? "/login" : `/login?returnTo=${encodeURIComponent(returnTo)}`} replace />;
}
