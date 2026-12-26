import { useWhatsAppConsent, useSaveWhatsAppConsent } from "../../account/whatsAppConsent";
import { errorMessage } from "../../api/errors";
import { Card, Toggle, useToast } from "../../shared/design-system";
import styles from "./member.module.css";

/**
 * WhatsApp updates for the customer (docs/56 section 2.1, task M-7): a reply from a business and a review request,
 * to the verified phone, for every business at once. Shown only where the environment sends WhatsApp. The switch
 * applies at once; turning it off (here, or answering "הסר" in WhatsApp) stops the messages, and the app and push
 * still carry every notice.
 */
export function WhatsAppCard() {
  const consent = useWhatsAppConsent();
  const save = useSaveWhatsAppConsent();
  const toast = useToast();
  if (!consent.data?.available) return null;
  const { granted, phoneVerified, phone } = consent.data;

  const change = (next: boolean) =>
    save.mutate(next, {
      onSuccess: () =>
        toast.show({
          tone: "success",
          icon: "check",
          message: next ? "עדכונים ב־WhatsApp הופעלו" : "עדכונים ב־WhatsApp הופסקו",
        }),
      onError: (error) =>
        toast.show({ tone: "danger", icon: "info", message: errorMessage(error, "לא הצלחנו לשמור. נסו שוב.") }),
    });

  return (
    <Card as="section" tone="cream" className={styles.settings} aria-labelledby="whatsapp-updates">
      <h2 id="whatsapp-updates" className={`tp-label tp-muted ${styles.settingsTitle}`}>
        WhatsApp
      </h2>
      {phoneVerified ? (
        <div className="tp-setting">
          <span className={styles.settingText} aria-hidden="true">
            <span>עדכונים ב־WhatsApp</span>
            <span id="whatsapp-hint" className="tp-caption">
              תשובות מבעלי מקצוע ובקשות לדירוג יישלחו למספר <bdi className="tp-ltr">{phone}</bdi>. אפשר להפסיק בכל רגע,
              גם בתשובה ״הסר״ ב־WhatsApp.
            </span>
          </span>
          <Toggle
            label="עדכונים ב־WhatsApp"
            hideLabel
            aria-describedby="whatsapp-hint"
            checked={granted}
            disabled={save.isPending}
            onChange={(event) => change(event.target.checked)}
          />
        </div>
      ) : (
        <p className="tp-caption tp-muted">כדי לקבל עדכונים ב־WhatsApp, צריך להתחבר עם מספר נייד מאומת.</p>
      )}
    </Card>
  );
}
