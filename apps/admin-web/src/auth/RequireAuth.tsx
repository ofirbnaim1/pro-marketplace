import { useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router";
import { useAuth } from "./AuthProvider";

/**
 * Renders the child routes when signed in; otherwise sends the visitor to `loginPath`, remembering where they were.
 * With `noteExpiry`, a session that ends while the visitor is here (the refresh token expired or was revoked, or the
 * API refused the token) adds `expired=1`, so the sign-in page can say why (the operator's routes, task OPS-1).
 */
export function RequireAuth({
  loginPath = "/login",
  noteExpiry = false,
}: {
  loginPath?: string;
  noteExpiry?: boolean;
}) {
  const { isSignedIn } = useAuth();
  const location = useLocation();
  // State, not a ref: set during render the way React allows (it re-renders this component before committing).
  const [wasSignedIn, setWasSignedIn] = useState(isSignedIn);
  if (isSignedIn && !wasSignedIn) setWasSignedIn(true);
  if (isSignedIn) return <Outlet />;
  // The fragment is dropped on purpose: it can hold an invitation token (docs/26 section 5.3).
  const returnTo = location.pathname + location.search;
  const params = new URLSearchParams(returnTo === "/" ? {} : { returnTo });
  if (noteExpiry && wasSignedIn) params.set("expired", "1");
  const query = params.toString();
  return <Navigate to={query ? `${loginPath}?${query}` : loginPath} replace />;
}
