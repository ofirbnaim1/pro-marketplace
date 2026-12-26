import { useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router";
import { Banner, Button, ButtonLink, EmptyState, Field, Radio, Skeleton, Textarea } from "../../shared/design-system";
import { focusFirstInvalid } from "../../shared/design-system/focus";
import { inquiryError, useMyInquiry } from "../inquiries/inquiries";
import { PhotoPicker } from "../inquiries/ChatPhotos";
import {
  businessAnswerDays,
  categories,
  categoryLabels,
  complaintError,
  maxComplaintPhotos,
  platformDecisionDays,
  useCreateComplaint,
  useMyComplaints,
  type ComplaintCategory,
} from "./complaints";
import styles from "./complaints.module.css";

/**
 * `/me/inquiries/<id>/report` (task TRUST-1, docs/55 section 9): "דיווח על בעיה" about a job with a business the customer
 * contacted through ProMarket. A category, the story in words and up to five photos. The page says plainly what happens
 * next and when: the business is asked to answer within three working days, and ProMarket's team decides within seven.
 * It is a report, not a mediation: ProMarket is a guide to professionals and not a party to the job.
 */
export function ReportProblemPage() {
  const { inquiryId = "" } = useParams();
  const inquiry = useMyInquiry(inquiryId);
  const complaints = useMyComplaints(inquiryId);

  if (inquiry.isPending || complaints.isPending) {
    return (
      <main className="tp-page tp-page--tabbar" aria-busy="true" aria-label="טוען">
        <Skeleton height={48} />
        <Skeleton height={200} />
      </main>
    );
  }
  if (inquiry.isError) {
    return (
      <main className="tp-page tp-page--center">
        <EmptyState
          icon="info"
          title="הפנייה לא נמצאה"
          titleAs="h1"
          action={
            <ButtonLink to="/me/inquiries" variant="secondary">
              להפניות שלי
            </ButtonLink>
          }
        >
          {inquiryError(inquiry.error, "בדקו את החיבור לאינטרנט ונסו שוב.")}
        </EmptyState>
      </main>
    );
  }
  const open = complaints.data?.items.find((c) => c.status === "open");
  return (
    <ReportForm
      inquiryId={inquiryId}
      businessName={inquiry.data.business?.displayName ?? "העסק"}
      alreadyOpen={open !== undefined}
    />
  );
}

function ReportForm({
  inquiryId,
  businessName,
  alreadyOpen,
}: {
  inquiryId: string;
  businessName: string;
  alreadyOpen: boolean;
}) {
  const navigate = useNavigate();
  const create = useCreateComplaint(inquiryId);
  const [category, setCategory] = useState<ComplaintCategory | "">("");
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [errors, setErrors] = useState<{ category?: string; description?: string }>({});
  const [failure, setFailure] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFailure(null);
    const found: typeof errors = {};
    if (category === "") found.category = "בחרו מה הייתה הבעיה.";
    if (description.trim().length < 10) found.description = "תארו את הבעיה בכמה מילים (לפחות 10 תווים).";
    setErrors(found);
    if (Object.keys(found).length > 0) {
      focusFirstInvalid(event.currentTarget);
      return;
    }
    try {
      await create.mutateAsync({ category: category as ComplaintCategory, description, files });
      void navigate(`/me/inquiries/${inquiryId}`, { replace: true });
    } catch (error) {
      setFailure(complaintError(error));
    }
  };

  return (
    <main className="tp-page tp-page--tabbar">
      <header className="tp-stack">
        <span className="tp-eyebrow">דיווח על בעיה</span>
        <h1>
          מה קרה עם <bdi>{businessName}</bdi>?
        </h1>
        <p className="tp-muted">
          ProMarket עוזרת למצוא בעלי מקצוע, והעבודה עצמה היא בינך לבין העסק. אם משהו השתבש, הדיווח מגיע גם לעסק וגם
          לצוות שלנו.
        </p>
      </header>

      {alreadyOpen ? (
        <>
          <Banner tone="info" icon="info">
            כבר יש דיווח פתוח על הפנייה הזו. אפשר לעקוב אחריו בשיחה.
          </Banner>
          <ButtonLink to={`/me/inquiries/${inquiryId}`} variant="secondary">
            חזרה לשיחה
          </ButtonLink>
        </>
      ) : (
        <form className={`tp-card ${styles.form}`} onSubmit={(event) => void submit(event)} noValidate>
          {failure && (
            <Banner tone="danger" icon="info">
              {failure}
            </Banner>
          )}
          <Field label="מה הייתה הבעיה?" required error={errors.category}>
            <fieldset className={styles.categories} aria-label="סוג הבעיה">
              {categories.map((value) => (
                <Radio
                  key={value}
                  name="category"
                  label={categoryLabels[value]}
                  checked={category === value}
                  onChange={() => setCategory(value)}
                />
              ))}
            </fieldset>
          </Field>
          <Field label="מה קרה?" required error={errors.description} help="עובדות, תאריכים וסכומים עוזרים לנו להכריע.">
            <Textarea
              rows={5}
              maxLength={1500}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </Field>
          <PhotoPicker files={files} onChange={setFiles} max={maxComplaintPhotos} disabled={create.isPending} />

          <section aria-labelledby="what-next" className="tp-stack">
            <h2 id="what-next" className="tp-label tp-muted">
              מה קורה עכשיו
            </h2>
            <ul className={styles.times}>
              <li>העסק מקבל הודעה ויכול להגיב פעם אחת, תוך {businessAnswerDays} ימי עסקים.</li>
              <li>הצוות של ProMarket בוחן את הדיווח ומחליט תוך {platformDecisionDays} ימי עסקים.</li>
              <li>ההחלטה והסבר קצר יופיעו בשיחה ותקבלו עליהם הודעה.</li>
            </ul>
            <p className="tp-caption tp-muted">
              הדיווח, התגובה והתמונות נראים לעסק ולצוות של ProMarket. ProMarket אינה צד לעבודה ואינה מתווכת בה, ולכן לא
              מחויבת להחזר כספי או לתיקון העבודה.
            </p>
          </section>

          <div className={styles.actions}>
            <Button type="submit" loading={create.isPending}>
              שליחת הדיווח
            </Button>
            <ButtonLink to={`/me/inquiries/${inquiryId}`} variant="ghost">
              ביטול
            </ButtonLink>
          </div>
        </form>
      )}
    </main>
  );
}
