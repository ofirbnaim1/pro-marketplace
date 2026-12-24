import { Navigate, useLocation } from "react-router";

/** A moved path: the same screen at its new path, with the query and hash kept (C-4). */
export function KeepQueryRedirect({ to }: { to: string }) {
  const { search, hash } = useLocation();
  return <Navigate to={to + search + hash} replace />;
}
