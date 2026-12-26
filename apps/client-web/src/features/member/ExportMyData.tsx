import { useMutation } from "@tanstack/react-query";
import { unwrap } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";
import { errorMessage, hasCode } from "../../api/errors";
import { useReauthenticate } from "../../auth/reauthenticate";
import { Banner, Button, Icon, useToast } from "../../shared/design-system";
import styles from "./member.module.css";

/** Saves a JSON document as a file the browser downloads. */
export function downloadJson(data: unknown, fileName: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * "ייצוא המידע שלי" (privacy amendment 13, PRIV-1): everything ProMarket keeps about the account, as one JSON file
 * (`GET /api/v1/me/export`). The API wants a sign-in within ten minutes (401 `auth.step_up_required`); then the row
 * says why and offers to sign in again, and the person comes back here to press it once more.
 */
export function ExportMyDataRow() {
  const api = useApi();
  const toast = useToast();
  const reauthenticate = useReauthenticate();
  const exportData = useMutation({
    mutationFn: () => unwrap(api.GET("/api/v1/me/export")),
    onSuccess: (data) => {
      downloadJson(data, `promarket-my-data-${new Date().toISOString().slice(0, 10)}.json`);
      toast.show({
        tone: "success",
        message: "הקובץ הורד. שמרו אותו במקום בטוח, כי הוא כולל את הפרטים וההודעות שלכם.",
      });
    },
  });
  const stepUp = hasCode(exportData.error, "auth.step_up_required");

  return (
    <>
      <button
        type="button"
        className="tp-setting"
        aria-busy={exportData.isPending}
        disabled={exportData.isPending}
        onClick={() => exportData.mutate()}
      >
        <span className={styles.settingText}>
          <span>ייצוא המידע שלי</span>
          <span className="tp-caption">
            {exportData.isPending ? "מכינים את הקובץ…" : "קובץ עם כל המידע שנשמר עליכם: פרטים, פניות, הודעות וביקורות"}
          </span>
        </span>
        <Icon name="chevron-left" />
      </button>
      {exportData.isError && (
        <div className="tp-stack" role="alert">
          <Banner tone={stepUp ? "warning" : "danger"} icon="info">
            {stepUp
              ? "כדי להגן על המידע שלכם, אפשר לייצא אותו רק זמן קצר אחרי ההתחברות. התחברו שוב ואז לחצו על ״ייצוא המידע שלי״."
              : errorMessage(exportData.error, "לא הצלחנו להכין את הקובץ. נסו שוב.")}
          </Banner>
          {stepUp && (
            <Button variant="secondary" icon="user" onClick={reauthenticate}>
              התחברות מחדש
            </Button>
          )}
        </div>
      )}
    </>
  );
}
