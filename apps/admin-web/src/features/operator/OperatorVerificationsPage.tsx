import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { unwrap, type Schemas } from "@promarket/api-client";
import { useRef, useState } from "react";
import { useApi } from "../../api/ApiProvider";
import {
  Banner,
  Button,
  Chip,
  Dialog,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Segmented,
  Skeleton,
  Textarea,
  useToast,
} from "../../shared/design-system";
import styles from "./operator.module.css";
import { countText, operatorError, useQueueKeys, when } from "./operator";

type Item = Schemas["VerificationQueueItem"];
type Status = Item["status"];

const statusText: Record<Status, string> = {
  pending: "ממתין",
  approved: "מאושר",
  rejected: "נדחה",
  suspended: "מושעה",
};

/**
 * `/operator/verifications` (docs/55 section 5): businesses that submitted their numbers, oldest first. Opening one
 * shows the numbers in full (audited) to check against the public registries by hand; then approve, reject with a
 * reason the owner sees, or suspend. Approval lists the business at once (rule R-1); suspension removes it.
 */
export function OperatorVerificationsPage() {
  const api = useApi();
  const [status, setStatus] = useState<Status>("pending");
  const [open, setOpen] = useState<Item | null>(null);
  const [term, setTerm] = useState("");
  const search = useRef<HTMLInputElement>(null);
  useQueueKeys(search);
  const queue = useQuery({
    queryKey: ["operator-verifications", status],
    queryFn: () => unwrap(api.GET("/api/v1/platform/marketplace/verifications", { params: { query: { status } } })),
    retry: false,
  });
  const needle = term.trim().toLowerCase();
  const items = (queue.data?.items ?? []).filter(
    (item) =>
      !needle ||
      item.displayName.toLowerCase().includes(needle) ||
      item.slug.toLowerCase().includes(needle) ||
      item.trades.some((trade) => trade.name.includes(needle)),
  );

  return (
    <>
      <PageHeader
        title="אימות עסקים"
        description="עסקים ששלחו מספרים לבדיקה, מהוותיק לחדש. אישור מפרסם את העסק בחיפוש."
      />
      <div className={styles.toolbar}>
        <Segmented
          label="מצב"
          value={status}
          onChange={setStatus}
          options={(Object.keys(statusText) as Status[]).map((value) => ({ value, label: statusText[value] }))}
        />
        <Input
          search
          ref={search}
          className={styles.search}
          type="search"
          aria-keyshortcuts="/"
          aria-label="חיפוש עסק"
          placeholder="חיפוש לפי שם, כתובת או תחום"
          value={term}
          onChange={(event) => setTerm(event.target.value)}
        />
        {queue.data && (
          <span className={`tp-caption tp-muted ${styles.count}`} aria-live="polite">
            {needle
              ? `${items.length} מתוך ${queue.data.items.length}`
              : countText(queue.data.items.length, "עסק אחד", "עסקים")}
          </span>
        )}
      </div>
      {queue.isError ? (
        <Banner tone="danger" icon="info">
          {operatorError(queue.error, "לא הצלחנו לטעון את התור. נסו שוב.")}
        </Banner>
      ) : !queue.data ? (
        <Skeleton height={160} />
      ) : items.length === 0 ? (
        <EmptyState icon={needle ? "search" : "check"} title={needle ? "לא נמצא עסק שמתאים" : "אין עסקים במצב הזה"}>
          {needle ? "נסו חיפוש אחר או נקו אותו." : status === "pending" ? "כל מי ששלח מספרים כבר נבדק." : undefined}
        </EmptyState>
      ) : (
        <table className={styles.table} aria-label="עסקים לאימות">
          <thead>
            <tr>
              <th scope="col">עסק</th>
              <th scope="col">תחומים</th>
              <th scope="col">נשלח</th>
              <th scope="col">
                <span className="tp-sr-only">פעולה</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.organizationId}>
                <td>
                  <strong>
                    <bdi>{item.displayName}</bdi>
                  </strong>
                  <br />
                  <span className={styles.muted} dir="ltr">
                    /p/{item.slug}
                  </span>
                </td>
                <td data-label="תחומים">
                  <span className={styles.wrap}>
                    {item.trades.map((trade) => (
                      <Chip key={trade.id} plain tone={trade.licensed ? "warning" : "neutral"}>
                        {trade.name}
                      </Chip>
                    ))}
                    {item.licenceRequired && !item.hasLicence && <Chip tone="danger">חסר מספר רישיון</Chip>}
                  </span>
                </td>
                <td data-label="נשלח">{when(item.submittedAt)}</td>
                <td className={styles.end}>
                  <Button size="sm" variant="secondary" data-row-action onClick={() => setOpen(item)}>
                    פתיחה ובדיקה
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {open && <CaseDialog item={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function CaseDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const api = useApi();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const opened = useQuery({
    queryKey: ["operator-verification", item.organizationId],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/platform/marketplace/verifications/{organizationId}", {
          params: { path: { organizationId: item.organizationId } },
        }),
      ),
    retry: false,
    gcTime: 0,
  });
  const decide = useMutation({
    mutationFn: (decision: "approve" | "reject" | "suspend") =>
      unwrap(
        api.POST("/api/v1/platform/marketplace/verifications/{organizationId}/decision", {
          params: { path: { organizationId: item.organizationId } },
          body: { decision, reason: reason.trim() || null },
        }),
      ),
    onSuccess: async (result) => {
      toast.show({ tone: "success", icon: "check", message: `${result.displayName}: ${statusText[result.status]}` });
      await queryClient.invalidateQueries({ queryKey: ["operator-verifications"] });
      onClose();
    },
  });
  const needsReason = reason.trim().length < 5;

  return (
    <Dialog
      open
      onClose={onClose}
      title={item.displayName}
      description="בדקו את המספרים מול רשם העוסקים ומרשם החשמלאים. הצפייה נרשמת ביומן."
      actions={
        <>
          <Button
            variant="ghost-danger"
            disabled={needsReason}
            loading={decide.isPending && decide.variables === "suspend"}
            onClick={() => decide.mutate("suspend")}
          >
            השעיה
          </Button>
          <Button
            variant="secondary"
            disabled={needsReason}
            loading={decide.isPending && decide.variables === "reject"}
            onClick={() => decide.mutate("reject")}
          >
            דחייה
          </Button>
          <Button loading={decide.isPending && decide.variables === "approve"} onClick={() => decide.mutate("approve")}>
            אישור
          </Button>
        </>
      }
    >
      {opened.isError ? (
        <Banner tone="danger" icon="info">
          {operatorError(opened.error, "לא הצלחנו לפתוח את התיק.")}
        </Banner>
      ) : !opened.data ? (
        <Skeleton height={80} />
      ) : (
        <dl className="tp-stack" style={{ gap: 4, margin: 0 }}>
          <div className="tp-row" style={{ justifyContent: "space-between" }}>
            <dt>מספר עוסק</dt>
            <dd dir="ltr" style={{ margin: 0 }}>
              {opened.data.registrationNumber ?? "—"}
            </dd>
          </div>
          <div className="tp-row" style={{ justifyContent: "space-between" }}>
            <dt>מספר רישיון</dt>
            <dd dir="ltr" style={{ margin: 0 }}>
              {opened.data.licenceNumber ?? "—"}
            </dd>
          </div>
        </dl>
      )}
      <Field label="סיבה" help="חובה לדחייה ולהשעיה (5 עד 500 תווים). בעל העסק יראה אותה.">
        <Textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} rows={2} />
      </Field>
      {decide.isError && (
        <Banner tone="danger" icon="info">
          {operatorError(decide.error, "לא הצלחנו לשמור את ההחלטה.")}
        </Banner>
      )}
    </Dialog>
  );
}
