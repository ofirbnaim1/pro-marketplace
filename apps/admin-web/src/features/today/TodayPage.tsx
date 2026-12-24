import { EmptyState } from "../../shared/design-system";
import { useStudio } from "../console/studio";

/**
 * `/o/:slug/today`: a placeholder for the professional's dashboard. The studio's day (classes, check-in, occupancy)
 * was removed with the studio vertical (docs/57 SR-2); the professional's own screens come later (docs/51 section 3.2).
 * Kept so the route, the console's home and the bundle budget (package.json `bundleBudget.screens`) still resolve.
 */
export function TodayPage() {
  const studio = useStudio();
  return (
    <>
      <header>
        <span className="tp-eyebrow">{studio.displayName}</span>
        <h1>לוח הבקרה</h1>
      </header>
      <EmptyState title="לוח הבקרה של בעל המקצוע — בקרוב" icon="home">
        בינתיים אפשר לנהל את האנשים, הצוות וההגדרות מהתפריט.
      </EmptyState>
    </>
  );
}
