import { useMutation, useQueryClient } from "@tanstack/react-query";
import { unwrap } from "@promarket/api-client";
import { useState } from "react";
import { useApi } from "../../api/ApiProvider";
import {
  Banner,
  Button,
  Card,
  CardTitle,
  Chip,
  EmptyState,
  Field,
  Segmented,
  Skeleton,
  Textarea,
} from "../../shared/design-system";
import { useStudio } from "../console/studio";
import {
  categoryLabels,
  complaintError,
  dayText,
  isLate,
  outcomeLabels,
  useBusinessComplaints,
  type Complaint,
} from "./complaints";
import styles from "./complaints.module.css";

type Filter = "open" | "closed";

const filters: { value: Filter; label: string }[] = [
  { value: "open", label: "פתוחים" },
  { value: "closed", label: "שנסגרו" },
];

/**
 * `/o/:slug/complaints` (task TRUST-1, docs/55 section 9): the reports customers filed about the business's jobs. The
 * owner answers each one once, within three working days (a working value); ProMarket's team then decides and the
 * customer sees the outcome. Customers' words are shown as text, never as markup.
 */
export function ComplaintsPage() {
  const studio = useStudio();
  const complaints = useBusinessComplaints(studio.organizationId);
  const [filter, setFilter] = useState<Filter>("open");
  const items = (complaints.data?.items ?? []).filter((item) => item.status === filter);

  return (
    <div className={styles.page}>
      <header>
        <span className="tp-eyebrow">{studio.displayName}</span>
        <h1>דיווחים על עבודות</h1>
        <p className="tp-muted">
          כשלקוח מדווח על בעיה, תקבלו הודעה וזמן להגיב פעם אחת. הצוות של ProMarket בוחן את הדיווח ומחליט, והלקוח רואה את
          ההחלטה.
        </p>
      </header>
      <Segmented label="סינון הדיווחים" options={filters} value={filter} onChange={setFilter} />
      {complaints.isPending ? (
        <Skeleton height={120} />
      ) : complaints.isError ? (
        <Banner tone="danger" icon="info">
          {complaintError(complaints.error, "לא הצלחנו לטעון את הדיווחים. נסו שוב.")}
        </Banner>
      ) : items.length === 0 ? (
        <EmptyState icon="check" title={filter === "open" ? "אין דיווחים פתוחים" : "אין דיווחים שנסגרו"}>
          {filter === "open" ? "כשלקוח ידווח על בעיה בעבודה, הדיווח יופיע כאן." : "דיווחים שהצוות סגר יופיעו כאן."}
        </EmptyState>
      ) : (
        <ul className={styles.list}>
          {items.map((item) => (
            <li key={item.id}>
              <ComplaintCard complaint={item} canAnswer={studio.can("marketplace.page.edit")} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ComplaintCard({ complaint, canAnswer }: { complaint: Complaint; canAnswer: boolean }) {
  const api = useApi();
  const studio = useStudio();
  const queryClient = useQueryClient();
  const [answer, setAnswer] = useState("");
  const open = complaint.status === "open";
  const send = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST("/api/v1/organizations/{organizationId}/complaints/{complaintId}/answer", {
          params: { path: { organizationId: studio.organizationId, complaintId: complaint.id } },
          body: { answer: answer.trim() },
        }),
      ),
    onSuccess: () => {
      setAnswer("");
      void queryClient.invalidateQueries({ queryKey: ["business-complaints", studio.organizationId] });
    },
  });

  return (
    <Card as="article" small>
      <div className={styles.head}>
        <CardTitle>{categoryLabels[complaint.category]}</CardTitle>
        <Chip tone={open ? "warning" : "success"}>{open ? "פתוח" : "נסגר"}</Chip>
      </div>
      <p className="tp-caption tp-muted">
        {complaint.customerName ? <bdi>{complaint.customerName}</bdi> : "לקוח"} · נשלח {dayText(complaint.createdAt)}
      </p>
      <p className={styles.words}>{complaint.description ?? "הנוסח נמחק לפי מדיניות הפרטיות."}</p>
      {complaint.photos.length > 0 && (
        <ul className={styles.photos} aria-label="תמונות מהלקוח">
          {complaint.photos.map((photo) => (
            <li key={photo.mediaId}>
              {photo.url && (
                <a href={photo.url} target="_blank" rel="noreferrer">
                  <img src={photo.thumbnailUrl ?? photo.url} alt="תמונה מהלקוח" loading="lazy" />
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
      {complaint.businessAnswer ? (
        <blockquote className={styles.answer}>
          <span className="tp-caption tp-muted">התגובה שלכם</span>
          <p>{complaint.businessAnswer}</p>
        </blockquote>
      ) : open && canAnswer ? (
        <form
          className="tp-stack"
          onSubmit={(event) => {
            event.preventDefault();
            if (answer.trim().length >= 2) send.mutate();
          }}
        >
          <Field
            label="התגובה שלכם"
            help={`אפשר להגיב פעם אחת, עד ${dayText(complaint.businessDueAt)}${isLate(complaint.businessDueAt) ? " (המועד עבר, אפשר עדיין להגיב)" : ""}. הלקוח והצוות של ProMarket יראו אותה.`}
          >
            <Textarea value={answer} onChange={(event) => setAnswer(event.target.value)} rows={4} maxLength={1500} />
          </Field>
          {send.isError && (
            <Banner tone="danger" icon="info">
              {complaintError(send.error, "לא הצלחנו לשמור את התגובה. נסו שוב.")}
            </Banner>
          )}
          <Button type="submit" loading={send.isPending} disabled={answer.trim().length < 2}>
            שליחת התגובה
          </Button>
        </form>
      ) : open ? (
        <p className="tp-caption tp-muted">רק בעלים של העסק יכולים להגיב לדיווח.</p>
      ) : null}
      {open && complaint.businessAnswer && (
        <p className="tp-caption tp-muted">הצוות של ProMarket יחליט עד {dayText(complaint.decisionDueAt)}.</p>
      )}
      {!open && complaint.outcome && (
        <p className={styles.outcome}>
          <strong>{outcomeLabels[complaint.outcome]}</strong>
          {complaint.outcomeNote && <> · {complaint.outcomeNote}</>}
        </p>
      )}
    </Card>
  );
}
