import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { unwrap, type Schemas } from "@promarket/api-client";
import { useState, type FormEvent } from "react";
import { useApi } from "../../api/ApiProvider";
import { errorMessage, hasCode } from "../../api/errors";
import {
  Banner,
  Button,
  Card,
  Chip,
  type ChipTone,
  Field,
  Input,
  Skeleton,
  PageHeader,
} from "../../shared/design-system";
import { useStudio } from "../console/studio";
import { LicencesSection } from "./LicencesSection";
import { shortDay } from "./reviewText";

type Verification = Schemas["BusinessVerification"];

const statusLabel: Record<Verification["status"], { text: string; tone: ChipTone }> = {
  pending: { text: "ממתין לאישור", tone: "info" },
  approved: { text: "עסק מאומת", tone: "success" },
  rejected: { text: "לא אושר", tone: "danger" },
  suspended: { text: "מושעה", tone: "danger" },
};

/**
 * `/o/:slug/verification` (docs/51 journey 2.2 step 3, docs/55 section 5): the business registration number and, for a
 * licensed trade, the licence number. A ProMarket operator checks them against the public registries; the page is
 * listed and shows "עסק מאומת" only after approval. The numbers are encrypted and never shown back.
 */
export function VerificationPage() {
  const api = useApi();
  const studio = useStudio();
  const queryClient = useQueryClient();
  const key = ["business-verification", studio.organizationId] as const;
  const [registration, setRegistration] = useState("");
  const [licence, setLicence] = useState("");
  const verification = useQuery({
    queryKey: key,
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/organizations/{organizationId}/business/verification", {
          params: { path: { organizationId: studio.organizationId } },
        }),
      ),
  });
  const submit = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST("/api/v1/organizations/{organizationId}/business/verification", {
          params: { path: { organizationId: studio.organizationId } },
          body: { registrationNumber: registration, licenceNumber: licence.trim() || null },
        }),
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(key, data);
      setRegistration("");
      setLicence("");
    },
  });

  if (verification.isError) {
    return (
      <Banner tone="danger" icon="info">
        {errorMessage(verification.error, "לא הצלחנו לטעון את מצב האימות. נסו שוב.")}
      </Banner>
    );
  }
  if (!verification.data) return <Skeleton height={240} />;

  const v = verification.data;
  const status = statusLabel[v.status];
  const canSubmit = v.status === "pending" || v.status === "rejected";

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (registration.trim()) submit.mutate();
  };

  return (
    <>
      <PageHeader back={`/o/${studio.slug}/today`} eyebrow={<bdi>{studio.displayName}</bdi>} title="אימות העסק" />
      <Card as="section" aria-label="מצב האימות" className="tp-stack">
        <div className="tp-row" style={{ justifyContent: "space-between" }}>
          <strong>מצב</strong>
          <Chip tone={status.tone}>{status.text}</Chip>
        </div>
        {v.submittedAt && v.status === "pending" && (
          <p className="tp-muted">
            הפרטים נשלחו ב־{shortDay(v.submittedAt)}. צוות ProMarket בודק אותם מול המרשמים, בדרך כלל תוך יומיים.
          </p>
        )}
        {!v.submittedAt && v.status === "pending" && (
          <p className="tp-muted">עוד לא נשלחו פרטים. דף העסק יופיע בחיפוש רק אחרי האימות.</p>
        )}
        {v.note && (v.status === "rejected" || v.status === "suspended") && (
          <Banner tone="warning" icon="info">
            <bdi>{v.note}</bdi>
          </Banner>
        )}
        {v.registrationNumberMasked && (
          <p className="tp-muted">
            מספר עוסק: <span dir="ltr">{v.registrationNumberMasked}</span>
            {v.licenceNumberMasked && (
              <>
                {" · "}מספר רישיון: <span dir="ltr">{v.licenceNumberMasked}</span>
              </>
            )}
          </p>
        )}
      </Card>

      {/* Licences for licensed trades (task TRUST-1): the number, holder, expiry and photo; the "מורשה" badge follows. */}
      <LicencesSection />

      {canSubmit && (
        <Card as="section" aria-labelledby="verification-form" className="tp-stack">
          <h2 id="verification-form">{v.submittedAt ? "עדכון הפרטים" : "שליחת פרטים לאימות"}</h2>
          <form className="tp-stack" style={{ gap: 16 }} onSubmit={onSubmit} noValidate>
            <Field
              label="מספר עוסק או ח.פ."
              help="8 או 9 ספרות"
              required
              error={fieldError(submit.error, "registration")}
            >
              <Input
                value={registration}
                onChange={(event) => setRegistration(event.target.value)}
                inputMode="numeric"
                dir="ltr"
                maxLength={12}
              />
            </Field>
            <Field
              label="מספר רישיון"
              help={
                v.licenceRequired
                  ? "לתחום שדורש רישיון (למשל חשמל): מספר הרישיון כאן, או הפרטים המלאים בכרטיס הרישיון למעלה"
                  : "רק לתחום שדורש רישיון"
              }
              error={fieldError(submit.error, "licence")}
            >
              <Input
                value={licence}
                onChange={(event) => setLicence(event.target.value)}
                inputMode="numeric"
                dir="ltr"
                maxLength={14}
              />
            </Field>
            {submit.isError && !fieldError(submit.error, "registration") && !fieldError(submit.error, "licence") && (
              <Banner tone="danger" icon="info">
                {errorMessage(submit.error, "לא הצלחנו לשלוח את הפרטים. נסו שוב.")}
              </Banner>
            )}
            <Button type="submit" loading={submit.isPending} disabled={!registration.trim()}>
              שליחה לאימות
            </Button>
          </form>
        </Card>
      )}
    </>
  );
}

function fieldError(error: unknown, field: "registration" | "licence"): string | undefined {
  if (
    field === "registration" &&
    hasCode(error, "verification.registration_invalid", "verification.registration_required")
  )
    return "כתבו 8 או 9 ספרות.";
  if (field === "licence" && hasCode(error, "verification.licence_required")) return "התחום שלכם דורש מספר רישיון.";
  if (field === "licence" && hasCode(error, "verification.licence_invalid")) return "כתבו 4 עד 12 ספרות.";
  return undefined;
}
