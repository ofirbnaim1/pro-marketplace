import { Navigate, useLocation, useParams } from "react-router";

/** A moved path: the same screen at its new path, with the query and hash kept (C-4). */
export function KeepQueryRedirect({ to }: { to: string }) {
  const { search, hash } = useLocation();
  return <Navigate to={to + search + hash} replace />;
}

/**
 * Tempo's studio app lived at `/s/<slug>/...`; the business page `/p/<slug>` replaced it (docs/57 SR-7). The Pages
 * worker answers 301 for these; this is the same move inside the app (the dev server, an old tab).
 */
export function StudioLinkRedirect() {
  const { slug = "" } = useParams();
  return <Navigate to={`/p/${encodeURIComponent(slug)}`} replace />;
}
