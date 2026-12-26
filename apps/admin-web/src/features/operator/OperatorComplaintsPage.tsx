import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { unwrap } from "@promarket/api-client";
import { useState } from "react";
import { useApi } from "../../api/ApiProvider";
import {
  Banner,
  Button,
  Card,
  CardTitle,
  Chip,
  Dialog,
  Field,
  Segmented,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from "../../shared/design-system";
import {
  categoryLabels,
  complaintError,
  dayText,
  isLate,
  outcomeLabels,
  outcomes,
  type Complaint,
  type ComplaintOutcome,
} from "../complaints/complaints";
import styles from "../complaints/complaints.module.css";
import { operatorError } from "./operator";

type Filter = "open" | "closed";

/**
 * `/operator/complaints` (task TRUST-1, docs/55 section 9): the complaints queue, oldest first. The operator reads the
 * customer's report, the business's answer and the photos (never the chat), sees how many reports the business has,
 * and closes the report with one of five outcomes and a short note the customer reads. Nothing happens to a business
 * automatically; "suspension" is the operator's deliberate choice and takes the business out of the directory.
 */
export function OperatorComplaintsPage() {
  const api = useApi();
  const [filter, setFilter] = useState<Filter>("open");
  const [open, setOpen] = useState<Complaint | null>(null);
  const queue = useQuery({
    queryKey: ["operator-complaints", filter],
    queryFn: () =>
      unwrap(api.GET("/api/v1/platform/marketplace/complaints", { params: { query: { status: filter } } })),
    retry: false,
  });

  return (
    <>
      <div className="tp-row" style={{ justifyContent: "space-between" }}>
        <h1>דיווחים על עבודות</h1>
        <Segmented
          label="מצב"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "open", label: "פתוחים" },
            { value: "closed", label: "שנסגרו" },
          ]}
        />
      </div>
      {queue.isError ? (
        <Banner tone="danger" icon="info">
          {operatorError(queue.error, "לא הצלחנו לטעון את הדיווחים. נסו שוב.")}
        </Banner>
      ) : !queue.data ? (
        <Skeleton height={160} />
      ) : queue.data.items.length === 0 ? (
        <p className="tp-muted">אין דיווחים במצב הזה.</p>
      ) : (
        <ul className={styles.list}>
          {queue.data.items.map((item) => (
            <li key={item.id}>
              <Card small>
                <div className={styles.head}>
                  <CardTitle>
                    <bdi>{item.business?.displayName ?? "עסק"}</bdi> · {categoryLabels[item.category]}
                  </CardTitle>
                  {item.status === "open" && (
                    <Chip tone={isLate(item.decisionDueAt) ? "danger" : "info"}>
                      להחלטה עד {dayText(item.decisionDueAt)}
                    </Chip>
                  )}
                </div>
                <div className={styles.counts}>
                  <Chip plain tone="neutral">
                    {item.businessOpenCount ?? 0} פתוחים · {item.businessTotalCount ?? 0} בסך הכול לעסק
                  </Chip>
                  <Chip plain tone={item.businessAnswer ? "success" : "warning"}>
                    {item.businessAnswer ? "העסק הגיב" : `העסק עוד לא הגיב (עד ${dayText(item.businessDueAt)})`}
                  </Chip>
                </div>
                <p className={styles.words}>{item.description ?? "תוכן הדיווח נמחק."}</p>
                {item.status === "open" ? (
                  <Button size="sm" variant="secondary" onClick={() => setOpen(item)}>
                    פתיחה והחלטה
                  </Button>
                ) : (
                  item.outcome && (
                    <p className={styles.outcome}>
                      <strong>{outcomeLabels[item.outcome]}</strong>
                      {item.outcomeNote && <> · {item.outcomeNote}</>}
                    </p>
                  )
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}
      {open && <DecideDialog complaint={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function DecideDialog({ complaint, onClose }: { complaint: Complaint; onClose: () => void }) {
  const api = useApi();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [outcome, setOutcome] = useState<ComplaintOutcome | "">("");
  const [note, setNote] = useState("");
  const decide = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST("/api/v1/platform/marketplace/complaints/{complaintId}/decision", {
          params: { path: { complaintId: complaint.id } },
          body: { outcome: outcome as ComplaintOutcome, note: note.trim() },
        }),
      ),
    onSuccess: async () => {
      toast.show({ tone: "success", icon: "check", message: "הדיווח נסגר והלקוח קיבל הודעה." });
      await queryClient.invalidateQueries({ queryKey: ["operator-complaints"] });
      onClose();
    },
  });
  const ready = outcome !== "" && note.trim().length >= 5;

  return (
    <Dialog
      open
      onClose={onClose}
      title={`${complaint.business?.displayName ?? "עסק"} · ${categoryLabels[complaint.category]}`}
      description="קראו את הדיווח ואת תגובת העסק, ובחרו תוצאה. ההסבר הקצר יוצג ללקוח ולעסק."
      actions={
        <Button loading={decide.isPending} disabled={!ready} onClick={() => decide.mutate()}>
          סגירת הדיווח
        </Button>
      }
    >
      <p className={styles.words}>{complaint.description ?? "תוכן הדיווח נמחק."}</p>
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
          <span className="tp-caption tp-muted">תגובת העסק</span>
          <p>{complaint.businessAnswer}</p>
        </blockquote>
      ) : (
        <p className="tp-caption tp-muted">העסק עוד לא הגיב.</p>
      )}
      <Field label="תוצאה" required>
        <Select value={outcome} onChange={(event) => setOutcome(event.target.value as ComplaintOutcome | "")}>
          <option value="">בחרו תוצאה</option>
          {outcomes.map((value) => (
            <option key={value} value={value}>
              {outcomeLabels[value]}
            </option>
          ))}
        </Select>
      </Field>
      {outcome === "suspension" && (
        <Banner tone="warning" icon="info">
          השעיה מסירה את העסק מהחיפוש מייד.
        </Banner>
      )}
      <Field label="הסבר קצר" required help="5 עד 500 תווים. הלקוח והעסק יראו אותו.">
        <Textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} rows={3} />
      </Field>
      {decide.isError && (
        <Banner tone="danger" icon="info">
          {complaintError(decide.error, "לא הצלחנו לשמור את ההחלטה. נסו שוב.")}
        </Banner>
      )}
    </Dialog>
  );
}
