import { useMutation, useQueryClient } from "@tanstack/react-query";
import { unwrap } from "@promarket/api-client";
import { useState } from "react";
import { useApi } from "../../api/ApiProvider";
import { errorMessage, hasCode } from "../../api/errors";
import { Banner, Button, Card, Chip } from "../../shared/design-system";
import { MfaEnroll, RecoveryCodes, StepUpDialog, useMfaStatus } from "./OperatorMfa";

/**
 * `/operator/security`: the operator's own second factor (SEC-3): how many recovery codes are left, new codes, and
 * moving to another phone. The last two need a code from the last ten minutes.
 */
export function OperatorSecurityPage() {
  const api = useApi();
  const queryClient = useQueryClient();
  const status = useMfaStatus();
  const [codes, setCodes] = useState<string[] | null>(null);
  const [moving, setMoving] = useState(false);
  const [stepUp, setStepUp] = useState(false);

  const regenerate = useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/platform/mfa/recovery-codes")),
    gcTime: 0,
    onSuccess: (result) => setCodes(result.codes),
    onError: (error) => {
      if (hasCode(error, "operator.mfa_step_up_required")) setStepUp(true);
    },
  });

  if (codes) {
    return (
      <RecoveryCodes
        codes={codes}
        onDone={() => void queryClient.invalidateQueries({ queryKey: ["operator"] }).then(() => setCodes(null))}
      />
    );
  }

  if (moving) return <MfaEnroll onFinished={() => setMoving(false)} />;

  const left = status.data?.recoveryCodesLeft ?? 0;
  return (
    <div className="tp-stack">
      <header>
        <span className="tp-eyebrow">צוות ProMarket</span>
        <h1>אבטחת החשבון</h1>
      </header>
      <Card as="section" aria-labelledby="op-sec-state" className="tp-stack">
        <h2 id="op-sec-state">אימות דו־שלבי</h2>
        <div className="tp-row" style={{ gap: 8 }}>
          <Chip tone={status.data?.enrolled ? "success" : "warning"}>{status.data?.enrolled ? "פעיל" : "כבוי"}</Chip>
          <span className="tp-muted">{left === 1 ? "נשאר קוד שחזור אחד" : `נשארו ${left} קודי שחזור`}</span>
        </div>
        {left <= 2 && status.data?.enrolled && (
          <Banner tone="warning" icon="info">
            כמעט נגמרו קודי השחזור. הפיקו קודים חדשים.
          </Banner>
        )}
        {regenerate.isError && !hasCode(regenerate.error, "operator.mfa_step_up_required") && (
          <Banner tone="danger" icon="info">
            {errorMessage(regenerate.error, "לא הצלחנו להפיק קודים. נסו שוב.")}
          </Banner>
        )}
        <div className="tp-row">
          <Button variant="secondary" loading={regenerate.isPending} onClick={() => regenerate.mutate()}>
            קודי שחזור חדשים
          </Button>
          <Button variant="secondary" onClick={() => setStepUp(true)}>
            אימות מחדש
          </Button>
          <Button variant="ghost" onClick={() => setMoving(true)}>
            החלפת מכשיר
          </Button>
        </div>
      </Card>
      <StepUpDialog open={stepUp} onClose={() => setStepUp(false)} />
    </div>
  );
}
