import { LegalPage } from "@promarket/legal";
import { NotFoundPage } from "../../app/NotFoundPage";
import { ButtonLink } from "../../shared/design-system";
import { buildLegalMode } from "./legalMode";

const home = (
  <ButtonLink to="/" variant="secondary">
    לדף הבית
  </ButtonLink>
);

/** `/terms` (task LEGAL-1): the terms of use, one Hebrew text for both apps, off unless the build publishes it. */
export function TermsPage() {
  return <LegalPage kind="terms" mode={buildLegalMode()} hidden={<NotFoundPage />} backLink={home} />;
}

/** `/privacy` (task LEGAL-1): the privacy policy. */
export function PrivacyPage() {
  return <LegalPage kind="privacy" mode={buildLegalMode()} hidden={<NotFoundPage />} backLink={home} />;
}
