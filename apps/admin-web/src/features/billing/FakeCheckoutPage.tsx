import { useMutation, useQuery } from "@tanstack/react-query";
import { unwrap } from "@promarket/api-client";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useApi } from "../../api/ApiProvider";
import { errorMessage } from "../../api/errors";
import { Banner, Button, Card, Checkbox, EmptyState, Skeleton } from "../../shared/design-system";
import styles from "./billing.module.css";
import { money } from "./billingText";

type Outcome = "succeeded" | "failed" | "canceled";

/**
 * `/pay/fake/:token`: the fake payment provider's hosted page (decision D-4, task M-9), for development and tests until
 * Grow or PayPlus is connected. It stands where the provider's page will: no sign-in, the link is the secret, and the
 * choice made here reaches the API as the provider's signed webhook, never through the redirect back. It asks for no
 * card details. One column at every width (D15).
 */
export function FakeCheckoutPage() {
  const api = useApi();
  const navigate = useNavigate();
  const { token = "" } = useParams();
  const [declineRenewals, setDeclineRenewals] = useState(false);
  const page = useQuery({
    queryKey: ["fake-checkout", token],
    queryFn: () => unwrap(api.GET("/api/v1/public/fake-payments/{token}", { params: { path: { token } } })),
    retry: false,
  });
  const complete = useMutation({
    mutationKey: ["fake-checkout", token, "complete"],
    mutationFn: (outcome: Outcome) =>
      unwrap(
        api.POST("/api/v1/public/fake-payments/{token}", {
          params: { path: { token } },
          body: { outcome, declineRenewals: outcome === "succeeded" && declineRenewals },
        }),
      ),
    onSuccess: (result) => void navigate(result.returnUrl, { replace: true }),
  });

  return (
    <main className="tp-page tp-stack">
      <div className={`tp-stack ${styles.checkout}`}>
        <header className="tp-stack" style={{ gap: 4 }}>
          <span className="tp-eyebrow">ספק תשלומים לדוגמה</span>
          <h1>תשלום מאובטח</h1>
        </header>
        <Banner tone="warning" icon="info">
          זו סביבת פיתוח: אין כאן חיוב אמיתי ואין להקליד פרטי כרטיס. בחרו מה יקרה בתשלום.
        </Banner>
        {page.isError ? (
          <EmptyState title="דף התשלום לא נמצא" icon="credit-card">
            {errorMessage(page.error, "פג תוקפו של הדף או שהקישור לא תקין. חזרו לדף המנוי ונסו שוב.")}
          </EmptyState>
        ) : !page.data ? (
          <Skeleton height={240} />
        ) : (
          <Card as="section" className="tp-stack" aria-labelledby="pay-title">
            <div className="tp-stack" style={{ gap: 4 }}>
              <span className="tp-muted">{page.data.businessName}</span>
              <h2 id="pay-title">מנוי ProMarket · {page.data.planName}</h2>
              <p className={styles.amount}>
                <strong>{money(page.data.amountMinor, page.data.currency)}</strong>
              </p>
              <span className="tp-muted">חיוב חודשי, כולל מע״מ. הכרטיס יישמר לחידושים.</span>
            </div>
            {page.data.status !== "pending" ? (
              <Banner tone="neutral" icon="info">
                דף התשלום הזה כבר נסגר.
              </Banner>
            ) : (
              <div className={styles.outcomes}>
                <Checkbox
                  label="שמירת כרטיס שהחיובים הבאים בו ייכשלו"
                  checked={declineRenewals}
                  onChange={(event) => setDeclineRenewals(event.target.checked)}
                />
                <Button
                  block
                  loading={complete.isPending && complete.variables === "succeeded"}
                  onClick={() => complete.mutate("succeeded")}
                >
                  תשלום מוצלח
                </Button>
                <Button
                  block
                  variant="secondary"
                  loading={complete.isPending && complete.variables === "failed"}
                  onClick={() => complete.mutate("failed")}
                >
                  הכרטיס נדחה
                </Button>
                <Button
                  block
                  variant="ghost"
                  loading={complete.isPending && complete.variables === "canceled"}
                  onClick={() => complete.mutate("canceled")}
                >
                  ביטול וחזרה
                </Button>
                {complete.isError && (
                  <Banner tone="danger" icon="info">
                    {errorMessage(complete.error)}
                  </Banner>
                )}
              </div>
            )}
          </Card>
        )}
      </div>
    </main>
  );
}
