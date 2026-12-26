import { ButtonLink, Card, CardTitle, Chip, Skeleton } from "../../shared/design-system";
import { categoryLabels, dayText, outcomeLabels, useMyComplaints, type Complaint } from "./complaints";
import styles from "./complaints.module.css";

/**
 * The customer's reports on one inquiry, under its chat (task TRUST-1, docs/55 section 9): where each one stands, the
 * business's answer and, once ProMarket's team closed it, the outcome with its note. The words are React text nodes only.
 * Where there is no open report, a quiet link opens the report form.
 */
export function ComplaintsPanel({ inquiryId, businessName }: { inquiryId: string; businessName: string }) {
  const complaints = useMyComplaints(inquiryId);
  if (complaints.isPending) return <Skeleton height={48} />;
  const items = complaints.data?.items ?? [];
  const hasOpen = items.some((c) => c.status === "open");

  return (
    <section className={styles.panel} aria-labelledby="complaints-title">
      <h2 id="complaints-title" className="tp-label tp-muted">
        דיווח על בעיה
      </h2>
      {items.map((complaint) => (
        <ComplaintCard key={complaint.id} complaint={complaint} businessName={businessName} />
      ))}
      {!hasOpen && (
        <p className={styles.askRow}>
          <span className="tp-muted">
            {items.length === 0 ? "אפשר לדווח על בעיה בעבודה." : "אפשר לדווח גם על בעיה נוספת."}
          </span>
          <ButtonLink to={`/me/inquiries/${inquiryId}/report`} variant="ghost" size="sm" icon="info">
            דיווח על בעיה
          </ButtonLink>
        </p>
      )}
    </section>
  );
}

export function ComplaintCard({ complaint, businessName }: { complaint: Complaint; businessName: string }) {
  const open = complaint.status === "open";
  return (
    <Card as="article" small>
      <div className={styles.cardHead}>
        <CardTitle>{categoryLabels[complaint.category]}</CardTitle>
        <Chip tone={open ? "warning" : "success"}>{open ? "בטיפול" : "הטיפול הסתיים"}</Chip>
      </div>
      {complaint.description && <p className={styles.words}>{complaint.description}</p>}
      {complaint.photos.length > 0 && (
        <ul className={styles.photos} aria-label="התמונות שצורפו">
          {complaint.photos.map((photo) => (
            <li key={photo.mediaId}>
              {photo.thumbnailUrl && <img src={photo.thumbnailUrl} alt="תמונה שצורפה לדיווח" loading="lazy" />}
            </li>
          ))}
        </ul>
      )}
      {complaint.businessAnswer ? (
        <blockquote className={styles.answer}>
          <span className="tp-caption tp-muted">התגובה של {businessName}</span>
          <p>{complaint.businessAnswer}</p>
        </blockquote>
      ) : (
        open && (
          <p className="tp-caption tp-muted">
            ביקשנו מהעסק להגיב עד {dayText(complaint.businessDueAt)}. את ההחלטה שלנו נשלח עד{" "}
            {dayText(complaint.decisionDueAt)}.
          </p>
        )
      )}
      {open && complaint.businessAnswer && (
        <p className="tp-caption tp-muted">צוות ProMarket יחליט עד {dayText(complaint.decisionDueAt)}.</p>
      )}
      {!open && complaint.outcome && (
        <div className={styles.outcome}>
          <strong>{outcomeLabels[complaint.outcome]}</strong>
          {complaint.outcomeNote && <p>{complaint.outcomeNote}</p>}
        </div>
      )}
    </Card>
  );
}
