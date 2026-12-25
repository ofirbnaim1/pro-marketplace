import { useState, type FormEvent } from "react";
import {
  Banner,
  Button,
  Card,
  Chip,
  EmptyState,
  Field,
  Icon,
  Input,
  Segmented,
  Skeleton,
  Textarea,
  useToast,
} from "../../shared/design-system";
import {
  DETAILS_MAX,
  ideaDate,
  ideaError,
  kindLabels,
  statusLabels,
  statusTones,
  TITLE_MAX,
  TITLE_MIN,
  useMyFeatureIdeas,
  useSendFeatureIdea,
  type FeatureIdea,
  type FeatureIdeaKind,
} from "./ideas";
import styles from "./ideas.module.css";

const kindOptions = (Object.keys(kindLabels) as FeatureIdeaKind[]).map((value) => ({
  value,
  label: kindLabels[value],
}));

/**
 * "רעיונות לשיפור", `/o/:slug/ideas` (migration 0160): a professional writes an idea for ProMarket and follows the
 * ones they sent, with the status and the team's answer. The ideas belong to the account, not to the business: the
 * customer app has the same screen at `/me/ideas`.
 */
export function IdeasPage() {
  return (
    <div className={styles.page}>
      <header>
        <span className="tp-eyebrow">ProMarket</span>
        <h1 className={styles.title}>רעיונות לשיפור</h1>
      </header>
      <IdeaForm />
      <MyIdeas />
    </div>
  );
}

function IdeaForm() {
  const [kind, setKind] = useState<FeatureIdeaKind>("new");
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [tried, setTried] = useState(false);
  const send = useSendFeatureIdea();
  const toast = useToast();
  const titleLength = title.trim().length;
  const titleError = tried && titleLength < TITLE_MIN ? "כתבו את הרעיון בכמה מילים." : undefined;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (titleLength < TITLE_MIN) return;
    send.mutate(
      { kind, title: title.trim(), details: details.trim() || null },
      {
        onSuccess: () => {
          toast.show({ tone: "success", icon: "check", message: "תודה! הרעיון הגיע לצוות" });
          setTitle("");
          setDetails("");
          setKind("new");
          setTried(false);
        },
      },
    );
  };

  return (
    <Card as="section" aria-labelledby="idea-form-title" className={styles.formCard}>
      <div className={styles.intro}>
        <span className={styles.tile} aria-hidden="true">
          <Icon name="lightbulb" />
        </span>
        <div className={styles.introText}>
          <h2 id="idea-form-title" className={styles.cardTitle}>
            יש לך רעיון?
          </h2>
          <p className="tp-muted">
            ספרו לנו מה יעזור לעסק שלכם ב־ProMarket. אנחנו קוראים כל רעיון ומעדכנים כאן מה קרה איתו.
          </p>
        </div>
      </div>
      <form className={styles.form} onSubmit={submit} noValidate>
        <Segmented label="סוג הרעיון" options={kindOptions} value={kind} onChange={setKind} block />
        <Field label="הרעיון בכמה מילים" required error={titleError} help={`${title.length}/${TITLE_MAX}`}>
          <Input
            value={title}
            maxLength={TITLE_MAX}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="למשל: תזכורת על פנייה שעוד לא עניתי עליה"
          />
        </Field>
        <Field label="פרטים" help="מה הייתם רוצים שיקרה, ואיך זה יעזור לכם? (לא חובה)">
          <Textarea
            value={details}
            maxLength={DETAILS_MAX}
            rows={4}
            onChange={(event) => setDetails(event.target.value)}
          />
        </Field>
        {send.isError && (
          <Banner tone="danger" icon="info">
            {ideaError(send.error, "לא הצלחנו לשלוח את הרעיון. נסו שוב.")}
          </Banner>
        )}
        <Button type="submit" icon="check" loading={send.isPending} className={styles.submit}>
          שליחת הרעיון
        </Button>
      </form>
    </Card>
  );
}

function MyIdeas() {
  const ideas = useMyFeatureIdeas();
  return (
    <section aria-labelledby="my-ideas" className={styles.list} aria-busy={ideas.isPending}>
      <h2 id="my-ideas" className={styles.sectionTitle}>
        הרעיונות ששלחתי
      </h2>
      {ideas.isPending ? (
        <Skeleton height={96} />
      ) : ideas.isError ? (
        <EmptyState
          icon="info"
          title="לא הצלחנו לטעון את הרעיונות"
          action={
            <Button variant="secondary" onClick={() => void ideas.refetch()}>
              נסו שוב
            </Button>
          }
        >
          {ideaError(ideas.error, "בדקו את החיבור לאינטרנט ונסו שוב.")}
        </EmptyState>
      ) : ideas.data.items.length === 0 ? (
        <p className="tp-muted">עוד לא שלחת רעיונות. הרעיון הראשון שלך יופיע כאן, עם הסטטוס שלו.</p>
      ) : (
        <ul className={styles.rows}>
          {ideas.data.items.map((idea) => (
            <li key={idea.id}>
              <IdeaCard idea={idea} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function IdeaCard({ idea }: { idea: FeatureIdea }) {
  return (
    <Card as="article" small aria-label={idea.title} className={styles.idea}>
      <div className={styles.ideaHead}>
        <strong className={styles.ideaTitle}>
          <bdi>{idea.title}</bdi>
        </strong>
        <Chip tone={statusTones[idea.status]}>{statusLabels[idea.status]}</Chip>
      </div>
      <p className="tp-caption tp-muted">
        {kindLabels[idea.kind]} · {ideaDate(idea.createdAt)}
      </p>
      {idea.details && (
        <p className={styles.details}>
          <bdi>{idea.details}</bdi>
        </p>
      )}
      {idea.response && (
        <div className={styles.response}>
          <span className="tp-label">תשובת הצוות</span>
          <p>
            <bdi>{idea.response}</bdi>
          </p>
        </div>
      )}
    </Card>
  );
}
