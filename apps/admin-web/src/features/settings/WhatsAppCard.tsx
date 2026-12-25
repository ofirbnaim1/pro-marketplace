import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { unwrap } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";
import { errorMessage } from "../../api/errors";
import { Card, Toggle, useToast } from "../../shared/design-system";

const whatsAppConsentKey = ["me", "whatsapp-consent"] as const;

/**
 * The professional's own WhatsApp updates (docs/56 section 2.1, task M-7): a new inquiry to their business, to the
 * phone they verified. One switch for the person (every business they work in), applied at once. Shown only where the
 * environment sends WhatsApp; the inquiries inbox and push carry every notice either way.
 */
export function WhatsAppCard() {
  const api = useApi();
  const queryClient = useQueryClient();
  const toast = useToast();
  const consent = useQuery({
    queryKey: whatsAppConsentKey,
    queryFn: () => unwrap(api.GET("/api/v1/me/whatsapp-consent")),
  });
  const save = useMutation({
    mutationKey: ["me", "whatsapp-consent.update"],
    mutationFn: (granted: boolean) =>
      unwrap(api.PUT("/api/v1/me/whatsapp-consent", { body: { granted, source: "console_settings" } })),
    onSuccess: (saved) => {
      queryClient.setQueryData(whatsAppConsentKey, saved);
      toast.show({
        tone: "success",
        icon: "check",
        message: saved.granted ? "הודעות וואטסאפ על פניות חדשות הופעלו" : "הודעות וואטסאפ הופסקו",
      });
    },
    onError: (error) =>
      toast.show({ tone: "danger", icon: "info", message: errorMessage(error, "לא הצלחנו לשמור. נסו שוב.") }),
  });

  if (!consent.data?.available) return null;
  const { granted, phoneVerified, phone } = consent.data;

  return (
    <Card as="section" aria-labelledby="whatsapp-title">
      <div className="tp-stack">
        <h2 id="whatsapp-title">וואטסאפ</h2>
        {phoneVerified ? (
          <>
            <Toggle
              label="הודעה בוואטסאפ על כל פנייה חדשה"
              aria-describedby="whatsapp-hint"
              checked={granted}
              disabled={save.isPending}
              onChange={(event) => save.mutate(event.target.checked)}
            />
            <p id="whatsapp-hint" className="tp-caption tp-muted">
              למספר <bdi className="tp-ltr">{phone}</bdi>, עם קישור לפנייה. ההגדרה אישית שלך ולא של העסק. אפשר להפסיק
              בכל רגע, גם בתשובה „הסר” בוואטסאפ. בשעות השקטות ההודעה מחכה לבוקר.
            </p>
          </>
        ) : (
          <p className="tp-caption tp-muted">
            כדי לקבל הודעות על פניות חדשות בוואטסאפ, צריך להתחבר עם מספר נייד מאומת.
          </p>
        )}
      </div>
    </Card>
  );
}
