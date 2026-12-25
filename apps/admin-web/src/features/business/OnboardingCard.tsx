import { Card, Chip, LinkRows, ProgressBar, type LinkRowItem } from "../../shared/design-system";
import { useStudio } from "../console/studio";
import { onboardingSteps, useBusinessPage, useVerification } from "./businessPage";
import { ListingStatus } from "./sections";

/**
 * The dashboard's guide for the owner (task M-2 console): until the page is in the directory, the onboarding steps
 * with what is left first, each opening that step of `/o/:slug/start`; once listed (or paused for unanswered
 * inquiries), the page's status. Only for
 * whoever edits the page, and out of the way when a read fails: it is a guide, not a gate.
 */
export function OnboardingCard() {
  const studio = useStudio();
  if (!studio.can("marketplace.page.edit")) return null;
  return <Steps />;
}

function Steps() {
  const { slug } = useStudio();
  const page = useBusinessPage();
  const verification = useVerification();
  if (page.isError || !page.data) return null;

  // Listed, or paused by rule R-7 (docs/56 section 1.3): the status, with the way back, comes first.
  if (page.data.listing.listed || page.data.pausedAt) return <ListingStatus page={page.data} />;

  const steps = onboardingSteps(page.data, verification.data);
  const doneCount = steps.filter((step) => step.done).length;
  const ordered = [...steps.filter((step) => !step.done), ...steps.filter((step) => step.done)];
  const items: LinkRowItem[] = ordered.map((step) => ({
    key: step.key,
    title: step.title,
    meta: step.hint,
    aside: step.done ? (
      <Chip tone="success">בוצע</Chip>
    ) : step.waiting ? (
      <Chip tone="info">ממתין</Chip>
    ) : step.optional ? (
      <Chip>לא חובה</Chip>
    ) : undefined,
    to: `/o/${slug}/start?step=${step.key}`,
  }));

  return (
    <Card as="section" aria-labelledby="onboarding-card" className="tp-stack">
      <div className="tp-stack" style={{ gap: 4 }}>
        <h2 id="onboarding-card">מעלים את העסק לאוויר</h2>
        <p className="tp-caption">
          {doneCount} מתוך {steps.length} שלבים. הבא בתור: {ordered[0]!.title}.
        </p>
      </div>
      <ProgressBar value={doneCount} max={steps.length} label="ההתקדמות בהקמת העסק" tone="sage" />
      <LinkRows label="שלבי ההקמה" items={items} />
    </Card>
  );
}
