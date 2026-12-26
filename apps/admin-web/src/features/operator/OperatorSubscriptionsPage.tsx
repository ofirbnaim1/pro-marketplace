import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { unwrap, type Schemas } from "@promarket/api-client";
import { useRef, useState, type FormEvent } from "react";
import { useApi } from "../../api/ApiProvider";
import { errorMessage } from "../../api/errors";
import {
  Banner,
  Button,
  Card,
  Chip,
  Dialog,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Segmented,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from "../../shared/design-system";
import styles from "../billing/billing.module.css";
import opStyles from "./operator.module.css";
import { countText, useQueueKeys } from "./operator";
import { day, money, subscriptionStates } from "../billing/billingText";

type Subscription = Schemas["OperatorSubscription"];
type Filter = "all" | "past_due" | "restricted" | "trialing" | "active" | "canceled";
type Action = "payment" | "credit" | "plan";

/** The sold plans' versions, seeded by migration 0109 (the operator token cannot read the customer's `GET /plans`). */
const planVersions = [
  { id: "00000000-0000-7000-8000-0000000000b6", label: "מייסדים · 49 ₪" },
  { id: "00000000-0000-7000-8000-0000000000b8", label: "מקצועי · 69 ₪" },
];

const filters: { value: Filter; label: string }[] = [
  { value: "all", label: "הכול" },
  { value: "past_due", label: "ממתינים" },
  { value: "restricted", label: "מושהים" },
  { value: "trialing", label: "בניסיון" },
  { value: "active", label: "פעילים" },
  { value: "canceled", label: "הסתיימו" },
];

/**
 * `/operator/subscriptions`: every business's subscription for the ProMarket team (docs/51 section 2.3, docs/53, task
 * M-9): record a manual payment (phase 1 takes payments by hand), grant a free month (the lead guarantee by hand),
 * move a business to a plan, run the daily billing job, and with the fake provider simulate a renewal or a payment
 * event, inside the operator's frame (OperatorLayout). It calls `/api/v1/platform/*`, which answers only a registered operator. Cards in one column on a phone and
 * in two on a computer, the same actions on both (D15).
 */
export function OperatorSubscriptionsPage() {
  const api = useApi();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Filter>("all");
  const [term, setTerm] = useState("");
  const search = useRef<HTMLInputElement>(null);
  useQueueKeys(search);
  const list = useQuery({
    queryKey: ["operator", "subscriptions", filter],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/platform/subscriptions", {
          params: { query: filter === "all" ? {} : { state: filter } },
        }),
      ),
  });
  const job = useMutation({
    mutationKey: ["operator", "billing.job"],
    mutationFn: () => unwrap(api.POST("/api/v1/platform/billing/daily-job")),
    onSuccess: (s) =>
      toast.show({
        tone: "success",
        icon: "check",
        message: `חודשו ${s.renewed}, זוכו ${s.credited} (מהם ${s.guaranteesGranted} בהתחייבות הפניות), נכשלו ${s.failed}, הושהו ${s.restricted}, הסתיימו ${s.canceled}`,
      }),
    onError: (error) => toast.show({ tone: "danger", icon: "info", message: errorMessage(error) }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["operator", "subscriptions"] }),
  });

  const needle = term.trim().toLowerCase();
  const items = (list.data?.items ?? []).filter(
    (s) => !needle || s.businessName.toLowerCase().includes(needle) || s.slug.toLowerCase().includes(needle),
  );

  return (
    <div className="tp-stack">
      <PageHeader
        title="מנויים"
        description="המנוי של כל עסק: רישום תשלום, חודש חינם ושינוי מסלול."
        actions={
          <Button variant="secondary" icon="clock" loading={job.isPending} onClick={() => job.mutate()}>
            הרצת החיוב היומי
          </Button>
        }
      />
      <div className={opStyles.toolbar}>
        <Segmented
          label="סינון לפי מצב"
          options={filters}
          value={filter}
          onChange={setFilter}
          className={styles.filters}
        />
        <Input
          search
          ref={search}
          className={opStyles.search}
          type="search"
          aria-keyshortcuts="/"
          aria-label="חיפוש עסק"
          placeholder="חיפוש לפי שם או כתובת"
          value={term}
          onChange={(event) => setTerm(event.target.value)}
        />
        {list.data && (
          <span className={`tp-caption tp-muted ${opStyles.count}`} aria-live="polite">
            {needle
              ? `${items.length} מתוך ${list.data.items.length}`
              : countText(list.data.items.length, "מנוי אחד", "מנויים")}
          </span>
        )}
      </div>
      {list.isError ? (
        <Banner tone="danger" icon="info">
          {errorMessage(list.error, "לא הצלחנו לטעון את המנויים. המסך פתוח לצוות ProMarket בלבד.")}
        </Banner>
      ) : !list.data ? (
        <Skeleton height={200} />
      ) : items.length === 0 ? (
        <EmptyState
          title={needle ? "לא נמצא עסק שמתאים" : "אין מנויים במצב הזה"}
          icon={needle ? "search" : "credit-card"}
        />
      ) : (
        <ul className={styles.plans} style={{ listStyle: "none", padding: 0, margin: 0 }} aria-label="מנויים">
          {items.map((subscription) => (
            <SubscriptionCard key={subscription.organizationId} subscription={subscription} />
          ))}
        </ul>
      )}
    </div>
  );
}

function SubscriptionCard({ subscription: s }: { subscription: Subscription }) {
  const api = useApi();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [action, setAction] = useState<Action | null>(null);
  const state = subscriptionStates[s.state];
  const path = { params: { path: { organizationId: s.organizationId } } };
  const done = (message: string) => {
    setAction(null);
    toast.show({ tone: "success", icon: "check", message });
  };
  const failed = (error: unknown) => toast.show({ tone: "danger", icon: "info", message: errorMessage(error) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["operator", "subscriptions"] });
  const simulate = useMutation({
    mutationKey: ["operator", "billing.simulate", s.organizationId],
    mutationFn: (event: Schemas["SimulateBillingRequest"]["event"]) =>
      unwrap(
        api.POST("/api/v1/platform/organizations/{organizationId}/billing/simulate", { ...path, body: { event } }),
      ),
    onSuccess: (result) => done(`${s.businessName}: ${subscriptionStates[result.state].label}`),
    onError: failed,
    onSettled: refresh,
  });

  return (
    <li>
      <Card as="article" className={styles.ops} aria-labelledby={`sub-${s.organizationId}`}>
        <div className={styles.currentHead}>
          <div className="tp-stack" style={{ gap: 2 }}>
            <h2 id={`sub-${s.organizationId}`} className={styles.planName} style={{ fontSize: "1.1rem" }}>
              {s.businessName}
            </h2>
            <span className="tp-muted" dir="ltr">
              /p/{s.slug}
            </span>
          </div>
          <Chip tone={state.tone}>{state.label}</Chip>
        </div>
        <dl className={styles.facts}>
          <div className={styles.fact}>
            <dt className="tp-muted">מסלול</dt>
            <dd>
              {s.planName} · {s.priceMinor === 0 ? "ללא תשלום" : money(s.priceMinor)}
            </dd>
          </div>
          <div className={styles.fact}>
            <dt className="tp-muted">{s.state === "trialing" ? "סוף הניסיון" : "סוף התקופה"}</dt>
            <dd>{day(s.state === "trialing" ? s.trialEndsAt : s.currentPeriodEnd) || "—"}</dd>
          </div>
          {s.graceEndsAt && (
            <div className={styles.fact}>
              <dt className="tp-muted">סוף תקופת החסד</dt>
              <dd>{day(s.graceEndsAt)}</dd>
            </div>
          )}
          <div className={styles.fact}>
            <dt className="tp-muted">תשלום</dt>
            <dd>{s.hasPaymentMethod ? `כרטיס שמור (${s.provider})` : s.provider === "manual" ? "ידני" : s.provider}</dd>
          </div>
        </dl>
        <div className={styles.opsRow}>
          {s.listed ? <Chip tone="success">בחיפוש</Chip> : <Chip tone="neutral">לא בחיפוש</Chip>}
          {s.cancelAtPeriodEnd && <Chip tone="warning">יסתיים בסוף התקופה</Chip>}
          {s.pendingPlanKey && <Chip tone="info">יעבור ל־{s.pendingPlanKey}</Chip>}
          {s.creditMonths > 0 && (
            <Chip tone="info">{s.creditMonths === 1 ? "חודש חינם אחד" : `${s.creditMonths} חודשים חינם`}</Chip>
          )}
        </div>
        <div className={`${styles.opsRow} ${styles.opsActions}`}>
          <Button size="sm" onClick={() => setAction("payment")}>
            רישום תשלום
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setAction("credit")} disabled={s.state === "canceled"}>
            חודש חינם
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setAction("plan")} disabled={s.state === "canceled"}>
            שינוי מסלול
          </Button>
        </div>
        <div className={`${styles.opsRow} ${styles.opsActions}`}>
          <span className="tp-muted">סימולציה (ספק לדוגמה):</span>
          <Button
            size="sm"
            variant="ghost"
            disabled={s.state === "canceled" || simulate.isPending}
            onClick={() => simulate.mutate("renewal_due")}
          >
            הגעה לחידוש
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={s.state === "canceled" || s.state === "trialing" || simulate.isPending}
            onClick={() => simulate.mutate("payment_succeeded")}
          >
            תשלום שהצליח
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={s.state === "canceled" || s.state === "trialing" || simulate.isPending}
            onClick={() => simulate.mutate("payment_failed")}
          >
            תשלום שנכשל
          </Button>
        </div>
      </Card>
      <PaymentDialog
        subscription={s}
        open={action === "payment"}
        onClose={() => setAction(null)}
        onDone={done}
        onError={failed}
      />
      <CreditDialog
        subscription={s}
        open={action === "credit"}
        onClose={() => setAction(null)}
        onDone={done}
        onError={failed}
      />
      <PlanDialog
        subscription={s}
        open={action === "plan"}
        onClose={() => setAction(null)}
        onDone={done}
        onError={failed}
      />
    </li>
  );
}

interface ActionDialogProps {
  subscription: Subscription;
  open: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
  onError: (error: unknown) => void;
}

function PaymentDialog({ subscription: s, open, onClose, onDone, onError }: ActionDialogProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState(String((s.priceMinor || 6900) / 100));
  const [method, setMethod] = useState<Schemas["RecordPaymentRequest"]["method"]>("transfer");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  const record = useMutation({
    mutationKey: ["operator", "billing.payment", s.organizationId],
    mutationFn: () =>
      unwrap(
        api.POST("/api/v1/platform/organizations/{organizationId}/billing/payments", {
          params: { path: { organizationId: s.organizationId } },
          body: { amountMinor: Math.round(Number(amount) * 100), method, reference: reference || undefined, reason },
        }),
      ),
    onSuccess: () => onDone(`התשלום של ${s.businessName} נרשם`),
    onError,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["operator", "subscriptions"] }),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    record.mutate();
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`רישום תשלום · ${s.businessName}`}
      description="החודש הבא נחשב משולם. עסק בניסיון עובר למסלול המקצועי."
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            חזרה
          </Button>
          <Button type="submit" form={`pay-${s.organizationId}`} loading={record.isPending}>
            רישום
          </Button>
        </>
      }
    >
      <form id={`pay-${s.organizationId}`} className="tp-stack" onSubmit={submit}>
        <Field label="סכום בש״ח, כולל מע״מ" required>
          <Input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} required />
        </Field>
        <Field label="אמצעי תשלום" required>
          <Select value={method} onChange={(event) => setMethod(event.target.value as typeof method)}>
            <option value="transfer">העברה בנקאית</option>
            <option value="cash">מזומן</option>
            <option value="check">צ׳ק</option>
            <option value="other">אחר</option>
          </Select>
        </Field>
        <Field label="אסמכתא" help="לא חובה">
          <Input value={reference} maxLength={100} onChange={(event) => setReference(event.target.value)} />
        </Field>
        <Field label="סיבה" required help="לפחות 5 תווים. הסיבה נשמרת ביומן">
          <Textarea
            value={reason}
            minLength={5}
            maxLength={500}
            onChange={(event) => setReason(event.target.value)}
            required
          />
        </Field>
      </form>
    </Dialog>
  );
}

function CreditDialog({ subscription: s, open, onClose, onDone, onError }: ActionDialogProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const grant = useMutation({
    mutationKey: ["operator", "billing.credit", s.organizationId],
    mutationFn: () =>
      unwrap(
        api.POST("/api/v1/platform/organizations/{organizationId}/billing/credits", {
          params: { path: { organizationId: s.organizationId } },
          body: { reason },
        }),
      ),
    onSuccess: () => onDone(`ל־${s.businessName} נוסף חודש חינם`),
    onError,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["operator", "subscriptions"] }),
  });
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`חודש חינם · ${s.businessName}`}
      description="החידוש הבא לא יחויב. ההענקה ידנית, במסגרת התחייבות הפניות."
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            חזרה
          </Button>
          <Button loading={grant.isPending} disabled={reason.trim().length < 5} onClick={() => grant.mutate()}>
            הוספה
          </Button>
        </>
      }
    >
      <Field label="סיבה" required help="לפחות 5 תווים. הסיבה נשמרת ביומן">
        <Textarea value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
      </Field>
    </Dialog>
  );
}

function PlanDialog({ subscription: s, open, onClose, onDone, onError }: ActionDialogProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [planVersionId, setPlanVersionId] = useState<string>("00000000-0000-7000-8000-0000000000b8");
  const [reason, setReason] = useState("");
  const move = useMutation({
    mutationKey: ["operator", "billing.plan", s.organizationId],
    mutationFn: () =>
      unwrap(
        api.PUT("/api/v1/platform/organizations/{organizationId}/billing/plan", {
          params: { path: { organizationId: s.organizationId } },
          body: { planVersionId, reason },
        }),
      ),
    onSuccess: (result) => onDone(`${s.businessName} במסלול ${result.planName}`),
    onError,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["operator", "subscriptions"] }),
  });
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`שינוי מסלול · ${s.businessName}`}
      description="המעבר מיידי וללא חיוב. המחיר החדש יחול מהחידוש הבא."
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            חזרה
          </Button>
          <Button loading={move.isPending} disabled={reason.trim().length < 5} onClick={() => move.mutate()}>
            שינוי
          </Button>
        </>
      }
    >
      <div className="tp-stack">
        <Field label="מסלול" required>
          <Select value={planVersionId} onChange={(event) => setPlanVersionId(event.target.value)}>
            {planVersions.map((plan) => (
              <option key={plan.id} value={plan.id}>
                {plan.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="סיבה" required help="לפחות 5 תווים. הסיבה נשמרת ביומן">
          <Textarea value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
        </Field>
      </div>
    </Dialog>
  );
}
