import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { unwrap, type Schemas } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";
import { Banner, Button, Card, Chip, Field, Select, Skeleton, Textarea, useToast } from "../../shared/design-system";
import { ideaDate, kindLabels, statusLabels, statusTones, type FeatureIdeaStatus } from "../ideas/ideas";
import styles from "../ideas/ideas.module.css";
import { operatorError } from "./operator";

type Item = Schemas["OperatorFeatureIdea"];
type Filter = FeatureIdeaStatus | "all";

const statuses = Object.keys(statusLabels) as FeatureIdeaStatus[];
const appLabels = { client: "לקוח/ה", console: "בעל/ת מקצוע" } as const;
const RESPONSE_MAX = 500;
const queryKey = ["operator-feature-ideas"] as const;

/**
 * `/operator/ideas` (migration 0160): every feature idea from the customer app and the console, newest first, with its
 * author and the count per status. The operator sets the status and an answer the author sees on their own screen;
 * both are audited without the text.
 */
export function OperatorIdeasPage() {
  const api = useApi();
  const [filter, setFilter] = useState<Filter>("new");
  const ideas = useQuery({
    queryKey: [...queryKey, filter],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/platform/feature-ideas", {
          params: { query: filter === "all" ? {} : { status: filter } },
        }),
      ),
    retry: false,
  });
  const counts = ideas.data?.counts;
  const total = counts ? statuses.reduce((sum, status) => sum + counts[status], 0) : undefined;

  return (
    <>
      <h1>רעיונות לשיפור</h1>
      <div className="tp-row" role="group" aria-label="סינון לפי סטטוס" style={{ gap: 6, flexWrap: "wrap" }}>
        {(["all", ...statuses] as Filter[]).map((option) => {
          const count = option === "all" ? total : counts?.[option];
          return (
            <Button
              key={option}
              size="sm"
              variant={filter === option ? "secondary" : "ghost"}
              aria-pressed={filter === option}
              onClick={() => setFilter(option)}
            >
              {option === "all" ? "הכל" : statusLabels[option]}
              {count !== undefined && ` (${count})`}
            </Button>
          );
        })}
      </div>
      {ideas.isError ? (
        <Banner tone="danger" icon="info">
          {operatorError(ideas.error, "לא הצלחנו לטעון את הרעיונות. נסו שוב.")}
        </Banner>
      ) : !ideas.data ? (
        <Skeleton height={160} />
      ) : ideas.data.items.length === 0 ? (
        <p className="tp-muted">אין רעיונות בסטטוס הזה.</p>
      ) : (
        <ul className={styles.rows}>
          {ideas.data.items.map((item) => (
            <li key={item.idea.id}>
              <OperatorIdea item={item} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function OperatorIdea({ item }: { item: Item }) {
  const { idea } = item;
  const api = useApi();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<FeatureIdeaStatus>(idea.status);
  const [response, setResponse] = useState(idea.response ?? "");
  const dirty = status !== idea.status || response.trim() !== (idea.response ?? "");
  const save = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST("/api/v1/platform/feature-ideas/{ideaId}", {
          params: { path: { ideaId: idea.id } },
          body: { status, response: response.trim() || null },
        }),
      ),
    onSuccess: async () => {
      toast.show({ tone: "success", icon: "check", message: "הרעיון עודכן. הכותב/ת יראו את העדכון במסך שלהם." });
      await queryClient.invalidateQueries({ queryKey });
    },
  });

  return (
    <Card as="article" aria-label={idea.title} className={styles.idea}>
      <div className={styles.ideaHead}>
        <strong className={styles.ideaTitle}>
          <bdi>{idea.title}</bdi>
        </strong>
        <Chip tone={statusTones[idea.status]}>{statusLabels[idea.status]}</Chip>
      </div>
      <p className="tp-caption tp-muted">
        {appLabels[idea.app]} · {kindLabels[idea.kind]} · {ideaDate(idea.createdAt)}
        {" · "}
        <bdi>{item.authorName ?? "ללא שם"}</bdi>
        {item.authorContact && (
          <>
            {" · "}
            <bdi className="tp-ltr" dir="ltr">
              {item.authorContact}
            </bdi>
          </>
        )}
      </p>
      {idea.details && (
        <p className={styles.details}>
          <bdi>{idea.details}</bdi>
        </p>
      )}
      <Field label="סטטוס">
        <Select value={status} onChange={(event) => setStatus(event.target.value as FeatureIdeaStatus)}>
          {statuses.map((option) => (
            <option key={option} value={option}>
              {statusLabels[option]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="תשובה לכותב/ת" help={`מופיעה במסך הרעיונות שלהם. ${response.length}/${RESPONSE_MAX}`}>
        <Textarea
          value={response}
          maxLength={RESPONSE_MAX}
          rows={2}
          onChange={(event) => setResponse(event.target.value)}
        />
      </Field>
      {save.isError && (
        <Banner tone="danger" icon="info">
          {operatorError(save.error, "לא הצלחנו לשמור. נסו שוב.")}
        </Banner>
      )}
      <div className="tp-row">
        <Button size="sm" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>
          שמירה
        </Button>
      </div>
    </Card>
  );
}
