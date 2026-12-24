import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { unwrap, type Schemas } from "@promarket/api-client";
import { useState, type FormEvent } from "react";
import { useApi } from "../../api/ApiProvider";
import { errorMessage } from "../../api/errors";
import { Banner, Button, Card, isTimeWindowValid, Skeleton, TimeRange, useToast } from "../../shared/design-system";
import { useStudio } from "../console/studio";

type NotificationSettings = Schemas["NotificationSettings"];

/**
 * The business's quiet hours (docs/30 D-4). The studio reminders (class, pass) are no longer offered here (docs/57,
 * C-4); the API still keeps their timing, which a save sends back unchanged until SR-7 removes it. Everyone with `organization.view` sees them;
 * `organization.settings.manage` changes them.
 */
export function NotificationSettingsCard() {
  const api = useApi();
  const { organizationId } = useStudio();
  const settings = useQuery({
    queryKey: ["studio", organizationId, "notification-settings"],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/organizations/{organizationId}/notification-settings", {
          params: { path: { organizationId } },
        }),
      ),
  });

  return settings.isError ? (
    <Banner tone="danger" icon="info">
      {errorMessage(settings.error, "לא הצלחנו לטעון את הגדרות ההתראות. נסו שוב.")}
    </Banner>
  ) : !settings.data ? (
    <Skeleton height={320} />
  ) : (
    // Keyed by version: after a save the form starts again from what the API returned.
    <NotificationSettingsForm key={settings.data.version} settings={settings.data} />
  );
}

function NotificationSettingsForm({ settings }: { settings: NotificationSettings }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const toast = useToast();
  const studio = useStudio();
  const editable = studio.can("organization.settings.manage");
  const [quietHours, setQuietHours] = useState(settings.quietHours);

  const save = useMutation({
    mutationKey: [studio.organizationId, "notifications.settings.update"],
    mutationFn: (body: Schemas["NotificationSettingsInput"]) =>
      unwrap(
        api.PUT("/api/v1/organizations/{organizationId}/notification-settings", {
          params: { path: { organizationId: studio.organizationId }, header: { "If-Match": settings.version } },
          body,
        }),
      ),
    onSuccess: (updated) => {
      queryClient.setQueryData(["studio", studio.organizationId, "notification-settings"], updated);
      toast.show({ tone: "success", icon: "check", message: "הגדרות ההתראות נשמרו" });
    },
  });

  const quietValid = isTimeWindowValid(quietHours);
  const changed = JSON.stringify(quietHours) !== JSON.stringify(settings.quietHours);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (quietValid && changed) save.mutate({ quietHours, reminders: settings.reminders });
  };

  return (
    <Card as="section" aria-label="התראות">
      <form className="tp-stack" onSubmit={submit} noValidate>
        <h2>התראות</h2>

        <fieldset className="tp-stack" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="tp-label">שעות שקטות</legend>
          <p className="tp-caption tp-muted">
            בשעות האלה תזכורות והודעות מהעסק מחכות לסוף החלון. כל לקוח יכול לקבוע שעות משלו. השעות לפי אזור הזמן של העסק
            (<bdi className="tp-ltr">{settings.timeZone}</bdi>).
          </p>
          <TimeRange label="שעות שקטות" value={quietHours} disabled={!editable} onChange={setQuietHours} />
        </fieldset>

        {save.isError && (
          <Banner tone="danger" icon="info">
            {errorMessage(save.error, "לא הצלחנו לשמור. נסו שוב.")}
          </Banner>
        )}
        {editable && (
          <div>
            <Button type="submit" loading={save.isPending} disabled={!changed || !quietValid}>
              שמירת הגדרות ההתראות
            </Button>
          </div>
        )}
      </form>
    </Card>
  );
}
