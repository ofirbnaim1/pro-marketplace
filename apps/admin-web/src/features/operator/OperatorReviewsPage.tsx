import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { unwrap, type Schemas } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";
import { Banner, Button, Card, Chip, Skeleton, useToast } from "../../shared/design-system";
import { reasonLabel, reviewStatus, scoresLine } from "../reviews/reviewText";
import { daysSince, operatorError, when } from "./operator";

type Item = Schemas["ModerationItem"];

/**
 * `/operator/reviews` (docs/55 section 6): reviews with an open report, oldest report first, with how long each has
 * waited (decide within 3 days). Keep it published or hide it; the decision closes its reports and is audited.
 */
export function OperatorReviewsPage() {
  const api = useApi();
  const queue = useQuery({
    queryKey: ["operator-review-reports"],
    queryFn: () => unwrap(api.GET("/api/v1/platform/marketplace/review-reports")),
    retry: false,
  });

  return (
    <>
      <h1>דיווחים על ביקורות</h1>
      {queue.isError ? (
        <Banner tone="danger" icon="info">
          {operatorError(queue.error, "לא הצלחנו לטעון את הדיווחים. נסו שוב.")}
        </Banner>
      ) : !queue.data ? (
        <Skeleton height={160} />
      ) : queue.data.items.length === 0 ? (
        <p className="tp-muted">אין דיווחים פתוחים.</p>
      ) : (
        <ul className="tp-stack" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {queue.data.items.map((item) => (
            <li key={item.reviewId}>
              <ReportedReview item={item} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function ReportedReview({ item }: { item: Item }) {
  const api = useApi();
  const toast = useToast();
  const queryClient = useQueryClient();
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
        message: result.status === "published" ? "הביקורת נשארת מפורסמת" : "הביקורת הוסתרה",
      });
      await queryClient.invalidateQueries({ queryKey: ["operator-review-reports"] });
    },
  });
  const status = reviewStatus[item.status] ?? { text: item.status, tone: "neutral" as const };
  // A review held by the automatic pre-screen has no report yet: it waits since it was written.
  const oldest = item.reports[0]?.createdAt ?? item.createdAt;
  const waited = oldest ? daysSince(oldest) : 0;

  return (
    <Card as="article" aria-label={`ביקורת על ${item.businessName}`}>
      <div className="tp-row" style={{ justifyContent: "space-between" }}>
        <strong>
          <bdi>{item.businessName}</bdi>
        </strong>
        <span className="tp-row" style={{ gap: 6 }}>
          <Chip tone={status.tone}>{status.text}</Chip>
          <Chip tone={waited >= 3 ? "danger" : "neutral"}>{waited === 0 ? "היום" : `${waited} ימים`}</Chip>
        </span>
      </div>
      <p className="tp-muted" style={{ margin: "4px 0" }}>
        <bdi>{item.reviewerName ?? "לקוח/ה לשעבר"}</bdi> · {when(item.createdAt)} · {scoresLine(item.scores)}
      </p>
      {item.text && (
        <p style={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>
          <bdi>{item.text}</bdi>
        </p>
      )}
      {item.reply && (
        <p className="tp-muted">
          תגובת העסק: <bdi>{item.reply}</bdi>
        </p>
      )}
      {item.reports.length === 0 && item.status === "held" && (
        <p className="tp-muted">נעצרה אוטומטית לפני פרסום: הטקסט כולל קישור, מספר טלפון, כתובת מייל או ניסוח חריף.</p>
      )}
      <ul style={{ margin: "8px 0", paddingInlineStart: 18 }}>
        {item.reports.map((report) => (
          <li key={report.id}>
            {report.reportedBy === "business" ? "העסק" : "לקוח"}: {reasonLabel(report.reason)}
            {report.note && (
              <>
                {" — "}
                <bdi>{report.note}</bdi>
              </>
            )}
          </li>
        ))}
      </ul>
      {decide.isError && (
        <Banner tone="danger" icon="info">
          {operatorError(decide.error, "לא הצלחנו לשמור את ההחלטה.")}
        </Banner>
      )}
      <div className="tp-row">
        <Button
          size="sm"
          loading={decide.isPending && decide.variables === "publish"}
          onClick={() => decide.mutate("publish")}
        >
          להשאיר מפורסמת
        </Button>
        <Button
          size="sm"
          variant="ghost-danger"
          loading={decide.isPending && decide.variables === "hide"}
          onClick={() => decide.mutate("hide")}
        >
          להסתיר
        </Button>
      </div>
    </Card>
  );
}
