import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { unwrap, type Schemas } from "@promarket/api-client";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useApi } from "../../api/ApiProvider";
import { errorMessage } from "../../api/errors";
import { Banner, Button, Card, Chip, Dialog, EmptyState, Skeleton, useToast } from "../../shared/design-system";
import { useStudio } from "../console/studio";
import styles from "./billing.module.css";
import {
  day,
  invoiceKinds,
  invoiceStatuses,
  money,
  planFeatures,
  priceText,
  subscriptionStates,
  unavailableReasons,
} from "./billingText";

type Choice = Schemas["PlanChoice"];

/**
 * `/o/:slug/billing`: the business's subscription (docs/53, task M-9). The current plan and its state, the plans with
 * what choosing each does (pay on the provider's page, upgrade now, or move at the end of the month), cancel and
 * resume, and the payment history. Owners act (`billing.manage`); admins see it (`billing.view`). One column on a
 * phone, the plans side by side on a computer, the same functions on both (D15).
 */
export function BillingPage() {
  const api = useApi();
  const studio = useStudio();
  const { organizationId } = studio;
  const [params, setParams] = useSearchParams();
  const checkoutId = params.get("checkout");
  const path = { params: { path: { organizationId } } };

  const billing = useQuery({
    queryKey: ["studio", organizationId, "billing"],
    queryFn: () => unwrap(api.GET("/api/v1/organizations/{organizationId}/billing", path)),
  });
  const plans = useQuery({
    queryKey: ["studio", organizationId, "billing", "plans"],
    queryFn: () => unwrap(api.GET("/api/v1/organizations/{organizationId}/billing/plans", path)),
  });
  const invoices = useQuery({
    queryKey: ["studio", organizationId, "billing", "invoices"],
    queryFn: () => unwrap(api.GET("/api/v1/organizations/{organizationId}/billing/invoices", path)),
  });

  if (!studio.can("billing.view")) {
    return (
      <EmptyState title="אין לך גישה למנוי של העסק" titleAs="h1" icon="shield">
        רק בעלי העסק ומנהלים רואים את המנוי.
      </EmptyState>
    );
  }

  return (
    <>
      <header>
        <span className="tp-eyebrow">
          <bdi>{studio.displayName}</bdi>
        </span>
        <h1>המנוי שלי</h1>
      </header>
      {checkoutId && <CheckoutResult checkoutId={checkoutId} onDone={() => setParams({}, { replace: true })} />}
      {billing.isError ? (
        <Banner tone="danger" icon="info">
          {errorMessage(billing.error, "לא הצלחנו לטעון את המנוי. נסו שוב.")}
        </Banner>
      ) : !billing.data ? (
        <div aria-busy="true">
          <span className="tp-sr-only">טוענים את המנוי…</span>
          <Skeleton height={160} />
        </div>
      ) : (
        <CurrentPlan billing={billing.data} />
      )}
      <section aria-labelledby="plans-title" className="tp-stack">
        <h2 id="plans-title">המסלולים</h2>
        {plans.isError ? (
          <Banner tone="danger" icon="info">
            {errorMessage(plans.error, "לא הצלחנו לטעון את המסלולים.")}
          </Banner>
        ) : !plans.data ? (
          <Skeleton height={220} />
        ) : (
          <div className={styles.plans}>
            {plans.data.items.map((choice) => (
              <PlanOption key={choice.plan.planKey} choice={choice} currentPlanKey={billing.data?.plan.planKey} />
            ))}
          </div>
        )}
        <p className="tp-muted">
          המחירים כוללים מע״מ. בלי עמלות על עבודות. התחייבות הפניות שלנו: חודש שבו לא הגיעה אליך אף פנייה בתחום ובעיר
          שלך — החודש הבא עלינו.
        </p>
      </section>
      <Card as="section" aria-labelledby="history-title" className="tp-stack">
        <h2 id="history-title">היסטוריית תשלומים</h2>
        {invoices.isError ? (
          <Banner tone="danger" icon="info">
            {errorMessage(invoices.error, "לא הצלחנו לטעון את ההיסטוריה.")}
          </Banner>
        ) : !invoices.data ? (
          <Skeleton height={80} />
        ) : invoices.data.items.length === 0 ? (
          <p className="tp-muted">עוד אין תשלומים.</p>
        ) : (
          <ul className={styles.history} aria-label="תשלומים">
            {invoices.data.items.map((invoice) => (
              <li key={invoice.id} className={styles.invoice}>
                <div className={styles.invoiceMain}>
                  <strong>{invoiceKinds[invoice.kind]}</strong>
                  <span className="tp-muted">
                    {invoice.planName} · {day(invoice.createdAt)}
                    {invoice.periodStart &&
                      invoice.periodEnd &&
                      ` · ${day(invoice.periodStart)}–${day(invoice.periodEnd)}`}
                  </span>
                  {invoice.documentNumber && <span className="tp-muted">מסמך {invoice.documentNumber}</span>}
                </div>
                <div className={styles.invoiceAmount}>
                  <strong>{money(invoice.amountMinor, invoice.currency)}</strong>
                  <Chip tone={invoiceStatuses[invoice.status].tone}>{invoiceStatuses[invoice.status].label}</Chip>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

/** The banner after the provider's page sends the owner back: the webhook decides, so a pending payment is polled. */
function CheckoutResult({ checkoutId, onDone }: { checkoutId: string; onDone: () => void }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { organizationId } = useStudio();
  // Not under the billing key: the billing data is refreshed once the provider's answer is in.
  const checkout = useQuery({
    queryKey: ["billing-checkout", organizationId, checkoutId],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/organizations/{organizationId}/billing/checkouts/{checkoutId}", {
          params: { path: { organizationId, checkoutId } },
        }),
      ),
    refetchInterval: (query) => (query.state.data?.status === "pending" ? 2000 : false),
  });
  const settled = checkout.data && checkout.data.status !== "pending";
  useEffect(() => {
    if (settled) void queryClient.invalidateQueries({ queryKey: ["studio", organizationId, "billing"] });
  }, [settled, queryClient, organizationId]);
  if (!checkout.data) return null;
  const { status, planName } = checkout.data;
  const banner =
    status === "succeeded"
      ? { tone: "success" as const, text: `התשלום התקבל. המסלול ${planName} פעיל.` }
      : status === "failed"
        ? { tone: "danger" as const, text: "התשלום נדחה. אפשר לנסות שוב עם כרטיס אחר." }
        : status === "pending"
          ? { tone: "info" as const, text: "ממתינים לאישור מחברת הסליקה…" }
          : { tone: "neutral" as const, text: "התשלום לא הושלם. המנוי לא השתנה." };
  return (
    <Banner tone={banner.tone} icon={status === "succeeded" ? "check" : "credit-card"}>
      <div className={styles.bannerRow}>
        <span role="status">{banner.text}</span>
        {status !== "pending" && (
          <Button variant="ghost" size="sm" onClick={onDone}>
            סגירה
          </Button>
        )}
      </div>
    </Banner>
  );
}

function CurrentPlan({ billing }: { billing: Schemas["BillingOverview"] }) {
  const api = useApi();
  const toast = useToast();
  const queryClient = useQueryClient();
  const studio = useStudio();
  const { organizationId } = studio;
  const [confirmCancel, setConfirmCancel] = useState(false);
  const state = subscriptionStates[billing.state];
  const manage = studio.can("billing.manage");
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["studio", organizationId, "billing"] });
  const cancel = useMutation({
    mutationKey: [organizationId, "billing.cancel"],
    mutationFn: () =>
      unwrap(
        api.POST("/api/v1/organizations/{organizationId}/billing/cancel", { params: { path: { organizationId } } }),
      ),
    onSuccess: () => {
      setConfirmCancel(false);
      toast.show({ tone: "success", icon: "check", message: "המנוי יסתיים בסוף התקופה ששולמה" });
    },
    onError: (error) => toast.show({ tone: "danger", icon: "info", message: errorMessage(error) }),
    onSettled: refresh,
  });
  const resume = useMutation({
    mutationKey: [organizationId, "billing.resume"],
    mutationFn: () =>
      unwrap(
        api.POST("/api/v1/organizations/{organizationId}/billing/resume", { params: { path: { organizationId } } }),
      ),
    onSuccess: () => toast.show({ tone: "success", icon: "check", message: "המנוי ממשיך כרגיל" }),
    onError: (error) => toast.show({ tone: "danger", icon: "info", message: errorMessage(error) }),
    onSettled: refresh,
  });
  const ends = billing.state === "trialing" ? billing.trialEndsAt : billing.currentPeriodEnd;

  return (
    <Card as="section" aria-labelledby="current-title" className="tp-stack">
      <div className={styles.currentHead}>
        <div className="tp-stack" style={{ gap: 4 }}>
          <span className="tp-eyebrow">המסלול שלך</span>
          <h2 id="current-title" className={styles.planName}>
            {billing.plan.displayName}
          </h2>
          <span className="tp-muted">{priceText(billing.plan)}</span>
        </div>
        <Chip tone={state.tone}>{state.label}</Chip>
      </div>
      <dl className={styles.facts}>
        {billing.state === "trialing" && billing.trialEndsAt && (
          <Fact label="הניסיון מסתיים">{day(billing.trialEndsAt)}</Fact>
        )}
        {billing.state !== "trialing" && billing.state !== "canceled" && billing.currentPeriodEnd && (
          <Fact label="התקופה הנוכחית עד">{day(billing.currentPeriodEnd)}</Fact>
        )}
        {billing.nextChargeAt && billing.nextChargeMinor !== null && billing.nextChargeMinor !== undefined && (
          <Fact label="החיוב הבא">
            {billing.nextChargeMinor === 0 ? "חודש חינם" : money(billing.nextChargeMinor)} · {day(billing.nextChargeAt)}
          </Fact>
        )}
        {billing.cardLast4 && <Fact label="אמצעי תשלום">כרטיס שמסתיים ב־{billing.cardLast4}</Fact>}
        {billing.creditMonths > 0 && (
          <Fact label="חודשים חינם">{billing.creditMonths === 1 ? "חודש אחד" : `${billing.creditMonths} חודשים`}</Fact>
        )}
      </dl>
      {billing.state === "trialing" && (
        <Banner tone="info" icon="clock">
          כל מה שבמסלול המקצועי, חינם עד {day(billing.trialEndsAt)}. כדי להישאר בחיפוש אחרי הניסיון, בחרו מסלול למטה.
          ימי הניסיון לא הולכים לאיבוד: החודש הראשון בתשלום מתחיל כשהניסיון נגמר.
        </Banner>
      )}
      {billing.state === "past_due" && (
        <Banner tone="warning" icon="credit-card">
          החיוב האחרון נכשל. העסק נשאר בחיפוש עד {day(billing.graceEndsAt)}; ננסה לחייב שוב. אפשר לבחור מסלול כדי לשלם
          עם כרטיס אחר.
        </Banner>
      )}
      {billing.state === "restricted" && (
        <Banner tone="danger" icon="credit-card">
          המנוי מושהה והעסק לא מופיע בחיפוש. בחרו מסלול ושלמו כדי לחזור.
        </Banner>
      )}
      {billing.state === "canceled" && (
        <Banner tone="neutral" icon="info">
          המנוי הסתיים והעסק לא מופיע בחיפוש. אפשר לחזור בכל רגע: בחרו מסלול.
        </Banner>
      )}
      {billing.pendingPlan && (
        <Banner tone="info" icon="calendar">
          מ־{day(billing.currentPeriodEnd)} תעברו למסלול {billing.pendingPlan.displayName} (
          {priceText(billing.pendingPlan)}).
        </Banner>
      )}
      {billing.cancelAtPeriodEnd && billing.state !== "canceled" && (
        <Banner tone="warning" icon="info">
          <div className={styles.bannerRow}>
            <span>המנוי יסתיים ב־{day(ends)}. עד אז העסק מופיע בחיפוש כרגיל.</span>
            {manage && (
              <Button variant="secondary" size="sm" loading={resume.isPending} onClick={() => resume.mutate()}>
                המשך המנוי
              </Button>
            )}
          </div>
        </Banner>
      )}
      {!billing.onlinePayments && (
        <p className="tp-muted">התשלום המקוון עוד לא פעיל. צוות ProMarket ישלח לך קישור לתשלום או יעדכן תשלום ידני.</p>
      )}
      {manage && !billing.cancelAtPeriodEnd && billing.state !== "canceled" && (
        <div>
          <Button variant="ghost-danger" size="sm" onClick={() => setConfirmCancel(true)}>
            ביטול המנוי
          </Button>
        </div>
      )}
      <Dialog
        open={confirmCancel}
        onClose={() => setConfirmCancel(false)}
        title="לבטל את המנוי?"
        description={
          billing.state === "restricted"
            ? "המנוי יסתיים עכשיו."
            : `העסק יישאר בחיפוש עד ${day(ends)}, ואחר כך ייצא ממנו. הדף נשאר זמין בקישור. אפשר לחזור בכל רגע.`
        }
        actions={
          <>
            <Button variant="secondary" onClick={() => setConfirmCancel(false)}>
              השארת המנוי
            </Button>
            <Button variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate()}>
              ביטול המנוי
            </Button>
          </>
        }
      />
    </Card>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className={styles.fact}>
      <dt className="tp-muted">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

const actionLabels: Record<Choice["change"], string> = {
  checkout: "בחירה ותשלום",
  upgrade: "שדרוג עכשיו",
  downgrade: "מעבר בסוף החודש",
  scheduled: "השארת המסלול הנוכחי",
  current: "המסלול שלך",
};

type SoldPlan = Schemas["ChangePlanRequest"]["planKey"];

function PlanOption({ choice, currentPlanKey }: { choice: Choice; currentPlanKey: string | undefined }) {
  const api = useApi();
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const studio = useStudio();
  const { organizationId } = studio;
  const [confirm, setConfirm] = useState(false);
  const { plan } = choice;
  const change = useMutation({
    mutationKey: [organizationId, "billing.changePlan", plan.planKey],
    mutationFn: (planKey: SoldPlan) =>
      unwrap(
        api.POST("/api/v1/organizations/{organizationId}/billing/plan", {
          params: { path: { organizationId } },
          body: { planKey },
        }),
      ),
    onSuccess: (result) => {
      setConfirm(false);
      if (result.outcome === "checkout" && result.checkoutUrl) {
        // The provider's hosted page; the fake provider's is a page of this app.
        if (result.checkoutUrl.startsWith("/")) void navigate(result.checkoutUrl);
        else window.location.assign(result.checkoutUrl);
        return;
      }
      toast.show({
        tone: "success",
        icon: "check",
        message:
          result.outcome === "upgraded"
            ? `שודרגתם למסלול ${plan.displayName}`
            : result.outcome === "scheduled"
              ? `המעבר למסלול ${plan.displayName} ייכנס בסוף החודש`
              : "המסלול נשאר כפי שהיה",
      });
    },
    onError: (error) => {
      setConfirm(false);
      toast.show({ tone: "danger", icon: "info", message: errorMessage(error) });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["studio", organizationId, "billing"] }),
  });
  const choose = () => {
    if (choice.change === "checkout") change.mutate(plan.planKey as SoldPlan);
    else setConfirm(true);
  };
  const manage = studio.can("billing.manage");
  const actionable = manage && (choice.available || choice.change === "scheduled");

  return (
    <Card as="article" selected={choice.current} className={styles.plan} aria-labelledby={`plan-${plan.planKey}`}>
      <div className="tp-stack" style={{ gap: 4 }}>
        <div className={styles.planTitle}>
          <h3 id={`plan-${plan.planKey}`}>{plan.displayName}</h3>
          {choice.current && <Chip tone="success">המסלול שלך</Chip>}
          {plan.planKey === "founders" && !choice.current && <Chip tone="info">מחיר נעול</Chip>}
        </div>
        <p className={styles.price}>
          <strong>{money(plan.priceMinor, plan.currency)}</strong> <span className="tp-muted">לחודש</span>
        </p>
      </div>
      <ul className={styles.features}>
        {(planFeatures[plan.planKey] ?? []).map((feature) => (
          <li key={feature}>{feature}</li>
        ))}
      </ul>
      {choice.unavailableReason && <p className="tp-muted">{unavailableReasons[choice.unavailableReason]}</p>}
      {!choice.current && manage && (
        <Button
          variant={choice.change === "checkout" || choice.change === "upgrade" ? "primary" : "secondary"}
          block
          disabled={!actionable}
          loading={change.isPending}
          onClick={choose}
        >
          {actionLabels[choice.change]}
        </Button>
      )}
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title={
          choice.change === "upgrade"
            ? `לשדרג למסלול ${plan.displayName}?`
            : choice.change === "scheduled"
              ? "להישאר במסלול הנוכחי?"
              : `לעבור למסלול ${plan.displayName}?`
        }
        description={
          choice.change === "upgrade"
            ? `המסלול מתחלף עכשיו. הכרטיס השמור יחויב בהפרש היחסי עד סוף התקופה, ומהחידוש הבא ${money(plan.priceMinor)} לחודש.`
            : choice.change === "scheduled"
              ? "המעבר שתוכנן לסוף החודש יבוטל."
              : `המעבר ייכנס בסוף התקופה ששולמה, ומאז ${money(plan.priceMinor)} לחודש.${plan.planKey === "founders" ? "" : " במעבר ממחיר מייסדים המחיר הנעול לא חוזר."}`
        }
        actions={
          <>
            <Button variant="secondary" onClick={() => setConfirm(false)}>
              חזרה
            </Button>
            <Button
              loading={change.isPending}
              // "Keep my plan" on a scheduled downgrade is choosing the current plan again.
              onClick={() => change.mutate((choice.change === "scheduled" ? currentPlanKey : plan.planKey) as SoldPlan)}
            >
              אישור
            </Button>
          </>
        }
      />
    </Card>
  );
}
