import { ButtonLink } from "../../shared/design-system";
import { useMyInquiries } from "../inquiries/inquiries";

/**
 * On a business's page (task TRUST-1): "דיווח על בעיה" for a signed-in customer who has an inquiry with this business.
 * Nothing at all for a visitor or for a customer who never contacted it; the report belongs to the inquiry.
 */
export function ReportProblemLink({ slug }: { slug: string }) {
  const inquiries = useMyInquiries();
  const mine = inquiries.data?.items.find((item) => item.business?.slug === slug);
  if (!mine) return null;
  return (
    <ButtonLink to={`/me/inquiries/${mine.id}/report`} variant="ghost" size="sm" icon="info">
      דיווח על בעיה בעבודה עם העסק
    </ButtonLink>
  );
}
