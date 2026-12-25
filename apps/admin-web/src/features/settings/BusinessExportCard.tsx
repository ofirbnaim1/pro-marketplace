import { useMutation } from "@tanstack/react-query";
import { unwrap } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";
import { errorMessage, hasCode } from "../../api/errors";
import { useReauthenticate } from "../../auth/reauthenticate";
import { Banner, Button, Card, useToast } from "../../shared/design-system";
import { todayIso } from "../../shared/utilities/dates";
import { useStudio } from "../console/studio";

/**
 * "ייצוא נתוני העסק" (privacy amendment 13, PRIV-1): everything ProMarket keeps for the business (page, prices,
 * customers' inquiries and messages, reviews, review links, invoices), as one JSON file
 * (`GET /organizations/{id}/business/export`, permission `business.export`, owners). The API wants a sign-in within ten
 * minutes (401 `auth.step_up_required`); then the card says why and offers to sign in again.
 */
export function BusinessExportCard() {
  const api = useApi();
  const toast = useToast();
  const studio = useStudio();
  const { organizationId } = studio;
  const reauthenticate = useReauthenticate();
  const exportData = useMutation({
    mutationKey: [organizationId, "business.export"],
    mutationFn: () =>
      unwrap(
        api.GET("/api/v1/organizations/{organizationId}/business/export", { params: { path: { organizationId } } }),
      ),
    onSuccess: (data) => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `promarket-business-data-${todayIso()}.json`;
      link.click();
      URL.revokeObjectURL(url);
      toast.show({
        tone: "success",
        icon: "check",
        message: "הקובץ ירד. יש בו פרטים של לקוחות: שמרו אותו במקום מאובטח.",
      });
    },
  });
  if (!studio.can("business.export")) return null;
  const stepUp = hasCode(exportData.error, "auth.step_up_required");

  return (
    <Card as="section" aria-labelledby="business-export" className="tp-stack">
      <h2 id="business-export">ייצוא נתוני העסק</h2>
      <p className="tp-muted">
        קובץ אחד עם כל מה שנשמר אצלנו על העסק: עמוד העסק והמחירים, הפניות וההודעות עם הלקוחות, הביקורות, קישורי הביקורת
        והחשבוניות. יש בו פרטים אישיים של לקוחות, אז שמרו אותו רק במקום מאובטח.
      </p>
      {exportData.isError && (
        <div className="tp-stack" role="alert">
          <Banner tone={stepUp ? "warning" : "danger"} icon="info">
            {stepUp
              ? "כדי להגן על נתוני הלקוחות, אפשר לייצא רק זמן קצר אחרי כניסה לחשבון. התחברו שוב, ואז לחצו שוב על ״ייצוא נתוני העסק״."
              : errorMessage(exportData.error, "לא הצלחנו להכין את הקובץ. נסו שוב.")}
          </Banner>
          {stepUp && (
            <Button variant="secondary" icon="log-out" onClick={reauthenticate}>
              התחברות מחדש
            </Button>
          )}
        </div>
      )}
      <div>
        <Button
          variant="secondary"
          icon="arrow-down"
          loading={exportData.isPending}
          onClick={() => exportData.mutate()}
        >
          ייצוא נתוני העסק
        </Button>
      </div>
    </Card>
  );
}
