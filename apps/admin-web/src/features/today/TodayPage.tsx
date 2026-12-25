import { ButtonLink, EmptyState } from "../../shared/design-system";
import { OnboardingCard } from "../business/OnboardingCard";
import { useStudio } from "../console/studio";

/**
 * `/o/:slug/today`: the professional's dashboard. For now it carries the business page's onboarding and listing
 * status (task M-2 console); inquiries and reviews waiting for a reply join it with their own tasks (docs/51 section
 * 3.2). Kept so the route, the console's home and the bundle budget (package.json `bundleBudget.screens`) resolve.
 */
export function TodayPage() {
  const studio = useStudio();
  return (
    <>
      <header>
        <span className="tp-eyebrow">{studio.displayName}</span>
        <h1>לוח הבקרה</h1>
      </header>
      <OnboardingCard />
      {studio.can("marketplace.page.edit") ? (
        <div className="tp-row">
          <ButtonLink to={`/o/${studio.slug}/business`} icon="edit" variant="secondary">
            עריכת דף העסק
          </ButtonLink>
          <ButtonLink to={`/o/${studio.slug}/share`} icon="share" variant="secondary">
            שיתוף הדף
          </ButtonLink>
        </div>
      ) : (
        <EmptyState title="ברוכים הבאים" icon="home">
          אפשר לנהל את הלקוחות, הצוות וההגדרות מהתפריט.
        </EmptyState>
      )}
    </>
  );
}
