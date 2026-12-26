import { TermsGateScreen } from "@promarket/legal/gate";
import type { ReactNode } from "react";
import { useSignOut } from "../../account/signOut";
import { errorMessage } from "../../api/errors";
import { useAuth } from "../../auth/AuthProvider";
import { Button, Skeleton } from "../../shared/design-system";
import { buildLegalMode } from "./legalMode";
import { useAcceptTerms, useTermsStatus } from "./terms";

/**
 * Holds the screens under it until the signed-in account has accepted the current terms of use and privacy policy (task
 * LEGAL-1): the first time, and again after a new version. Nothing is asked of a visitor who is not signed in, or while
 * the legal pages are off in this build (`VITE_LEGAL_PUBLISHED`). If the status cannot be read the screens open: the
 * record is made at acceptance, and a failed read must not lock a person out of their inquiries.
 */
export function TermsGate({ children }: { children: ReactNode }) {
  const mode = buildLegalMode();
  const { isSignedIn } = useAuth();
  const active = mode !== "hidden" && isSignedIn;
  const status = useTermsStatus(active);
  const accept = useAcceptTerms();
  const signOut = useSignOut();

  if (!active) return <>{children}</>;
  if (status.isPending) {
    return (
      <main className="tp-page tp-stack" aria-busy="true">
        <span className="tp-sr-only">טוענים…</span>
        <Skeleton height={56} />
        <Skeleton height={240} />
      </main>
    );
  }
  if (status.isError || status.data.accepted) return <>{children}</>;

  return (
    <TermsGateScreen
      update={status.data.acceptedVersion !== null}
      version={status.data.version}
      effectiveDate={status.data.effectiveDate}
      audience="customer"
      pending={accept.isPending}
      error={accept.isError ? errorMessage(accept.error, "לא הצלחנו לשמור את האישור. נסו שוב.") : null}
      onAccept={() => accept.mutate()}
      signOut={
        <Button variant="ghost" onClick={() => void signOut()}>
          התנתקות
        </Button>
      }
    />
  );
}
