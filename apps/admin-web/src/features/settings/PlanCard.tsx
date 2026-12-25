import { useQuery } from "@tanstack/react-query";
import { unwrap } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";
import { errorMessage } from "../../api/errors";
import { Banner, ButtonLink, Card, Chip, Skeleton } from "../../shared/design-system";
import { formatDate, toIsoDate } from "../../shared/utilities/dates";
import { priceText, subscriptionStates as states } from "../billing/billingText";
import { useStudio } from "../console/studio";

/** The business's ProMarket plan and subscription state (GET /billing, `billing.view`), with a link to the billing page. */
export function PlanCard() {
  const api = useApi();
  const studio = useStudio();
  const { organizationId } = studio;
  const billing = useQuery({
    queryKey: ["studio", organizationId, "billing"],
    queryFn: () =>
      unwrap(api.GET("/api/v1/organizations/{organizationId}/billing", { params: { path: { organizationId } } })),
    enabled: studio.can("billing.view"),
  });
  if (!studio.can("billing.view")) return null;

  return (
    <Card as="section" aria-labelledby="plan" className="tp-stack">
      <h2 id="plan">המנוי ל־ProMarket</h2>
      {billing.isError ? (
        <Banner tone="danger" icon="info">
          {errorMessage(billing.error, "לא הצלחנו לטעון את פרטי המנוי. נסו שוב.")}
        </Banner>
      ) : !billing.data ? (
        <div aria-busy="true">
          <span className="tp-sr-only">טוענים את פרטי המנוי…</span>
          <Skeleton height={48} />
        </div>
      ) : (
        <>
          <div className="tp-row" style={{ gap: 8 }}>
            <strong>{billing.data.plan.displayName}</strong>
            <Chip tone={states[billing.data.state].tone}>{states[billing.data.state].label}</Chip>
          </div>
          <p className="tp-muted">
            {priceText(billing.data.plan)}
            {billing.data.state === "trialing" &&
              billing.data.trialEndsAt &&
              ` · הניסיון מסתיים ב־${formatDate(toIsoDate(new Date(billing.data.trialEndsAt)))}`}
            {billing.data.state !== "trialing" &&
              billing.data.currentPeriodEnd &&
              ` · התקופה הנוכחית עד ${formatDate(toIsoDate(new Date(billing.data.currentPeriodEnd)))}`}
          </p>
          <div>
            <ButtonLink to={`/o/${studio.slug}/billing`} variant="secondary" size="sm" icon="credit-card">
              ניהול המנוי
            </ButtonLink>
          </div>
        </>
      )}
    </Card>
  );
}
