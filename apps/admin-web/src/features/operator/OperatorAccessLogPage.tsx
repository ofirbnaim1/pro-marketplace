import { useInfiniteQuery } from "@tanstack/react-query";
import { unwrap, type Schemas } from "@promarket/api-client";
import { useState } from "react";
import { useApi } from "../../api/ApiProvider";
import { errorMessage, hasCode } from "../../api/errors";
import { Banner, Button, Chip, Skeleton, TableScroll } from "../../shared/design-system";
import { StepUpDialog } from "./OperatorMfa";

type Entry = Schemas["OperatorAccessLogEntry"];

const stamp = new Intl.DateTimeFormat("he-IL", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

const outcomes: Record<Entry["outcome"], { label: string; tone: "success" | "warning" }> = {
  allowed: { label: "הותר", tone: "success" },
  mfa_required: { label: "נדרש אימות", tone: "warning" },
  mfa_enrollment_required: { label: "נדרשת הפעלת אימות", tone: "warning" },
  step_up_required: { label: "נדרש אימות מחדש", tone: "warning" },
};

/**
 * `/operator/access-log`: who used which operator route on which record, newest first (SEC-3). It lists route names and
 * record ids only: no message text, no phone numbers. Reading it needs a code from the last ten minutes.
 */
export function OperatorAccessLogPage() {
  const api = useApi();
  const [stepUp, setStepUp] = useState(false);
  const log = useInfiniteQuery({
    queryKey: ["operator", "access-log"],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET("/api/v1/platform/access-log", { params: { query: { limit: 50, before: pageParam ?? undefined } } }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextBefore ?? null,
    retry: false,
  });
  const rows = log.data?.pages.flatMap((page) => page.items) ?? [];
  const needsCode = hasCode(log.error, "operator.mfa_step_up_required");

  return (
    <div className="tp-stack">
      <header>
        <span className="tp-eyebrow">צוות ProMarket</span>
        <h1>יומן גישה</h1>
        <p className="tp-muted">
          מי צפה בכל רשומה או שינה אותה, ומתי. היומן לא כולל תוכן הודעות או מספרי טלפון, ואי אפשר לשנות אותו.
        </p>
      </header>
      {needsCode ? (
        <Banner tone="warning" icon="info">
          <span>היומן מציג מי ראה מה, ולכן נדרש קוד חדש מהאפליקציה. </span>
          <Button variant="secondary" size="sm" onClick={() => setStepUp(true)}>
            אימות מחדש
          </Button>
        </Banner>
      ) : log.isError ? (
        <Banner tone="danger" icon="info">
          {errorMessage(log.error, "לא הצלחנו לטעון את היומן. נסו שוב.")}
        </Banner>
      ) : !log.data ? (
        <div aria-busy="true" className="tp-stack">
          <span className="tp-sr-only">טוענים את היומן…</span>
          <Skeleton height={48} />
          <Skeleton height={48} />
        </div>
      ) : rows.length === 0 ? (
        <p className="tp-muted">עוד אין רשומות ביומן.</p>
      ) : (
        <TableScroll label="יומן גישה">
          <table className="tp-table tp-table--compact tp-table--stack">
            <caption className="tp-sr-only">יומן גישה של צוות ProMarket</caption>
            <thead>
              <tr>
                <th scope="col">מתי</th>
                <th scope="col">מי</th>
                <th scope="col">פעולה</th>
                <th scope="col">רשומה</th>
                <th scope="col">תוצאה</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((entry) => (
                <tr key={entry.id}>
                  <td className="tp-num">{stamp.format(new Date(entry.occurredAt))}</td>
                  <td data-label="מי" dir="ltr">
                    {entry.operatorEmail}
                  </td>
                  <td data-label="פעולה" dir="ltr">
                    {entry.method} {entry.action}
                  </td>
                  <td data-label="רשומה" dir="ltr">
                    {entry.targetId ? `${entry.targetType} ${entry.targetId.slice(0, 8)}` : "—"}
                  </td>
                  <td data-label="תוצאה">
                    <Chip tone={outcomes[entry.outcome].tone}>{outcomes[entry.outcome].label}</Chip>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      {log.hasNextPage && (
        <div>
          <Button variant="secondary" loading={log.isFetchingNextPage} onClick={() => void log.fetchNextPage()}>
            רשומות קודמות
          </Button>
        </div>
      )}
      <StepUpDialog
        open={stepUp}
        onClose={() => {
          setStepUp(false);
          void log.refetch();
        }}
      />
    </div>
  );
}
