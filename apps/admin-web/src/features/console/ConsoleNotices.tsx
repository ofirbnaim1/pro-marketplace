import { subscriptionStateOf } from "../../account/account";
import { codeMessage } from "../../api/errors";
import { useProblemCode } from "../../api/problems";
import { Banner, ButtonLink } from "../../shared/design-system";
import { securityPath } from "../security/securityPath";
import { useStudio } from "./studio";

/**
 * The states that block the studio's pages as a whole, once above the page (each page still shows its own error):
 * an owner or admin without MFA gets 403 `auth.mfa_required` on every studio route (docs/27 section 3.6, A-5), and a
 * restricted subscription answers writes with 402 `billing.restricted` (docs/28 section 4). The subscription state
 * comes from GET /me when it carries it, or from a request that already answered 402. A failed renewal (`past_due`)
 * blocks nothing but is shown to those who see the billing page, with the way there.
 */
export function ConsoleNotices() {
  const { membership, organizationId, slug, can } = useStudio();
  const mfa = useProblemCode(["auth.mfa_required"], organizationId);
  const restricted =
    useProblemCode(["billing.restricted"], organizationId) || subscriptionStateOf(membership) === "restricted";
  // docs/28 section 3: a failed renewal keeps everything working, but the owner sees it on every page until it is paid.
  const pastDue = !restricted && can("billing.view") && subscriptionStateOf(membership) === "past_due";
  if (!mfa && !restricted && !pastDue) return null;
  return (
    <>
      {mfa && (
        <Banner tone="warning" icon="shield">
          <div className="tp-stack" style={{ gap: 8 }}>
            <span>{codeMessage("auth.mfa_required")} ההגדרה נמשכת כדקה ודורשת אפליקציית אימות בטלפון.</span>
            <div>
              <ButtonLink to={securityPath} variant="secondary" size="sm" icon="shield">
                הפעלת אימות דו־שלבי
              </ButtonLink>
            </div>
          </div>
        </Banner>
      )}
      {restricted && (
        <Banner tone="warning" icon="credit-card">
          {codeMessage("billing.restricted")}
        </Banner>
      )}
      {pastDue && (
        <Banner tone="warning" icon="credit-card">
          <div className="tp-stack" style={{ gap: 8 }}>
            <span>החיוב האחרון של המנוי נכשל. העסק עדיין מופיע בחיפוש, אבל כדאי לעדכן את אמצעי התשלום.</span>
            <div>
              <ButtonLink to={`/o/${slug}/billing`} variant="secondary" size="sm" icon="credit-card">
                למנוי ולתשלום
              </ButtonLink>{" "}
              <ButtonLink to={`/o/${slug}/rules#billing`} variant="ghost" size="sm" icon="info">
                מה הכלל
              </ButtonLink>
            </div>
          </div>
        </Banner>
      )}
    </>
  );
}
