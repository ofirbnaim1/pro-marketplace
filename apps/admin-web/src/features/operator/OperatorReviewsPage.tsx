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
  Input,
  PageHeader,
  Skeleton,
  useToast,
} from "../../shared/design-system";
import { reasonLabel, reviewStatus, scoresLine } from "../reviews/reviewText";
import styles from "./operator.module.css";
import { countText, daysSince, operatorError, useQueueKeys, when } from "./operator";

type Item = Schemas["ModerationItem"];

/**
 * `/operator/reviews` (docs/55 section 6): reviews with an open report, oldest report first, with how long each has
 * waited (decide within 3 days). Keep it published or hide it; the decision closes its reports and is audited.
 */
export function OperatorReviewsPage() {
  const api = useApi();
  const [open, setOpen] = useState<Item | null>(null);
  const [term, setTerm] = useState("");
  const search = useRef<HTMLInputElement>(null);
  useQueueKeys(search);
  const queue = useQuery({
    queryKey: ["operator-review-reports"],
    queryFn: () => unwrap(api.GET("/api/v1/platform/marketplace/review-reports")),
    retry: false,
  });
  const needle = term.trim().toLowerCase();
  const items = (queue.data?.items ?? []).filter(
    (item) =>
      !needle ||
      item.businessName.toLowerCase().includes(needle) ||
      (item.reviewerName ?? "").toLowerCase().includes(needle) ||
      (item.text ?? "").toLowerCase().includes(needle),
  );

  return (
    <>
      <PageHeader
        title="דיווחים על ביקורות"
        description="ביקורות שדווחו, מהוותיקה לחדשה. יש להחליט תוך 3 ימים: להשאיר את הביקורת מפורסמת או להסתיר אותה."
      />
      <div className={styles.toolbar}>
        <Input
          search
          ref={search}
          className={styles.search}
          type="search"
          aria-keyshortcuts="/"
          aria-label="חיפוש ביקורת"
          placeholder="חיפוש לפי עסק, כותב או טקסט"
          value={term}
          onChange={(event) => setTerm(event.target.value)}
        />
        {queue.data && (
          <span className={`tp-caption tp-muted ${styles.count}`} aria-live="polite">
            {needle
              ? `${items.length} מתוך ${queue.data.items.length}`
              : countText(queue.data.items.length, "ביקורת אחת", "ביקורות")}
          </span>
        )}
      </div>
      {queue.isError ? (
        <Banner tone="danger" icon="info">
          {operatorError(queue.error, "לא הצלחנו לטעון את הדיווחים. נסו שוב.")}
        </Banner>
      ) : !queue.data ? (
        <Skeleton height={160} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={needle ? "search" : "check"}
          title={needle ? "לא נמצאה ביקורת שמתאימה" : "אין דיווחים פתוחים"}
        >
          {needle ? "נסו חיפוש אחר או נקו אותו." : "כל הביקורות שדווחו כבר טופלו."}
        </EmptyState>
      ) : (
        <table className={styles.table} aria-label="ביקורות שדווחו">
          <thead>
            <tr>
              <th scope="col">עסק</th>
              <th scope="col">הביקורת</th>
              <th scope="col">הדיווח</th>
              <th scope="col">מחכה</th>
              <th scope="col">
                <span className="tp-sr-only">פעולה</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const waited = item.reports[0] ? daysSince(item.reports[0].createdAt) : 0;
              return (
                <tr key={item.reviewId}>
                  <td>
                    <strong>
                      <bdi>{item.businessName}</bdi>
                    </strong>
                  </td>
                  <td>
                    <span className={styles.clip}>
                      <bdi>{item.text || scoresLine(item.scores)}</bdi>
                    </span>
                  </td>
                  <td data-label="הדיווח">
                    {item.reports.length > 1
                      ? `${item.reports.length} דיווחים`
                      : reasonLabel(item.reports[0]?.reason ?? "")}
                  </td>
                  <td data-label="מחכה">
                    <Chip tone={waited >= 3 ? "danger" : "neutral"}>{waited === 0 ? "היום" : `${waited} ימים`}</Chip>
                  </td>
                  <td className={styles.end}>
                    <Button size="sm" variant="secondary" data-row-action onClick={() => setOpen(item)}>
                      פתיחה והחלטה
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {open && <DecisionDialog item={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function DecisionDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const api = useApi();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [confirmHide, setConfirmHide] = useState(false);
  const decide = useMutation({
    mutationFn: (decision: "publish" | "hide") =>
      unwrap(
        api.POST("/api/v1/platform/marketplace/reviews/{reviewId}/decision", {
          params: { path: { reviewId: item.reviewId } },
          body: { decision },
        }),
      ),
    onSuccess: async (result) => {
      toast.show({
        tone: "success",
        icon: "check",
        message: result.status === "published" ? "הביקורת נשארה מפורסמת" : "הביקורת הוסתרה",
      });
      await queryClient.invalidateQueries({ queryKey: ["operator-review-reports"] });
      onClose();
    },
  });
  const status = reviewStatus[item.status] ?? { text: item.status, tone: "neutral" as const };

  return (
    <Dialog
      open
      onClose={onClose}
      title={<bdi>{item.businessName}</bdi>}
      description={
        <>
          <bdi>{item.reviewerName ?? "לקוח מאומת"}</bdi> · {when(item.createdAt)} · {scoresLine(item.scores)}
        </>
      }
      actions={
        confirmHide ? (
          <>
            <Button variant="ghost" onClick={() => setConfirmHide(false)}>
              ביטול
            </Button>
            <Button
              variant="ghost-danger"
              loading={decide.isPending && decide.variables === "hide"}
              onClick={() => decide.mutate("hide")}
            >
              כן, להסתיר
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost-danger" onClick={() => setConfirmHide(true)}>
              הסתרה
            </Button>
            <Button
              loading={decide.isPending && decide.variables === "publish"}
              onClick={() => decide.mutate("publish")}
            >
              להשאיר מפורסמת
            </Button>
          </>
        )
      }
    >
      <div className="tp-stack" style={{ gap: 8 }}>
        <Chip tone={status.tone}>{status.text}</Chip>
        {item.text && (
          <p style={{ whiteSpace: "pre-line", overflowWrap: "anywhere", margin: 0 }}>
            <bdi>{item.text}</bdi>
          </p>
        )}
        {item.reply && (
          <p className="tp-muted" style={{ margin: 0 }}>
            תשובת העסק: <bdi>{item.reply}</bdi>
          </p>
        )}
        <ul style={{ margin: 0, paddingInlineStart: 18 }}>
          {item.reports.map((report) => (
            <li key={report.id}>
              {report.reportedBy === "business" ? "העסק" : "לקוח"}: {reasonLabel(report.reason)}
              {report.note && (
                <>
                  {" · "}
                  <bdi>{report.note}</bdi>
                </>
              )}
            </li>
          ))}
        </ul>
        {confirmHide && (
          <Banner tone="warning" icon="info">
            ההסתרה סוגרת את הדיווחים, והביקורת לא תוצג בדף העסק. היא נשמרת ביומן.
          </Banner>
        )}
        {decide.isError && (
          <Banner tone="danger" icon="info">
            {operatorError(decide.error, "לא הצלחנו לשמור את ההחלטה. נסו שוב.")}
          </Banner>
        )}
      </div>
    </Dialog>
  );
}
