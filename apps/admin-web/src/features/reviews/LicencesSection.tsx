import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ProMarketApiError, unwrap, type Schemas } from "@promarket/api-client";
import { useState, type FormEvent } from "react";
import { useApi } from "../../api/ApiProvider";
import { errorMessage, hasCode } from "../../api/errors";
import {
  Banner,
  Button,
  Card,
  Chip,
  DateInput,
  type ChipTone,
  Field,
  Input,
  Skeleton,
} from "../../shared/design-system";
import { useUploadPicture } from "../console/media";
import { useStudio } from "../console/studio";

type LicenceTrade = Schemas["LicenceTrade"];
type Licence = Schemas["Licence"];

const statusLabel: Record<Licence["status"], { text: string; tone: ChipTone }> = {
  pending: { text: "ממתין לבדיקה", tone: "info" },
  approved: { text: "מורשה", tone: "success" },
  rejected: { text: "לא אושר", tone: "danger" },
  expired: { text: "פג תוקף", tone: "warning" },
};

const day = new Intl.DateTimeFormat("he-IL", { day: "numeric", month: "numeric", year: "numeric" });
const dayText = (isoDate: string) => day.format(new Date(`${isoDate}T12:00:00`));

const errors: Record<string, string> = {
  "licence.number_invalid": "מספר הרישיון: 3 עד 20 תווים (אותיות, ספרות ומקף).",
  "licence.type_invalid": "כתבו את סוג הרישיון (2 עד 60 תווים).",
  "licence.holder_invalid": "כתבו את שם בעל הרישיון (2 עד 80 תווים).",
  "licence.expiry_required": "בחרו את תאריך התפוגה.",
  "licence.expired": "תוקף הרישיון הסתיים. שלחו רישיון בתוקף.",
  "licence.expiry_too_far": "בדקו את תאריך התפוגה.",
  "licence.number_required": "כתבו את מספר הרישיון.",
  "licence.photo_invalid": "התמונה לא נקלטה. נסו להעלות אותה שוב.",
  "licence.pending_exists": "כבר נשלח רישיון לבדיקה לתחום הזה.",
  "licence.already_approved": "הרישיון מאושר. אפשר לשלוח חידוש 60 יום לפני התפוגה.",
};

/**
 * Licences for the licensed trades (task TRUST-1, docs/55 section 10), on the verification page. For each trade that
 * needs a licence (electricity, gas) the owner enters the licence type, number, holder's name, expiry date and, if
 * they like, a photo. The number is encrypted; the photo is private to the owner and ProMarket's team. After the
 * team approves it, the business page shows "מורשה" until the expiry date. Without one the business is not listed.
 */
export function LicencesSection() {
  const api = useApi();
  const studio = useStudio();
  const licences = useQuery({
    queryKey: ["business-licences", studio.organizationId],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/organizations/{organizationId}/business/licences", {
          params: { path: { organizationId: studio.organizationId } },
        }),
      ),
  });
  if (licences.isError)
    return (
      <Banner tone="danger" icon="info">
        {errorMessage(licences.error, "לא הצלחנו לטעון את הרישיונות. נסו שוב.")}
      </Banner>
    );
  if (!licences.data) return <Skeleton height={160} />;
  if (licences.data.items.length === 0) return null;
  return (
    <>
      {licences.data.items.map((item) => (
        <LicenceCard key={item.trade.id} item={item} requiredForListing={licences.data.requiredForListing} />
      ))}
    </>
  );
}

function LicenceCard({ item, requiredForListing }: { item: LicenceTrade; requiredForListing: boolean }) {
  const api = useApi();
  const studio = useStudio();
  const queryClient = useQueryClient();
  const upload = useUploadPicture();
  const current = item.licence;
  const [editing, setEditing] = useState(current === null || current.status === "rejected");
  const [licenceType, setLicenceType] = useState(item.licenceLabel ?? "");
  const [number, setNumber] = useState("");
  const [holder, setHolder] = useState("");
  const [expiresOn, setExpiresOn] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);

  const submit = useMutation({
    mutationFn: async () => {
      let photoMediaId: string | null = null;
      if (file) {
        const picture = await upload.mutateAsync({ purpose: "licence_photo", ownerId: studio.organizationId, file });
        photoMediaId = picture.id;
      }
      return unwrap(
        api.POST("/api/v1/organizations/{organizationId}/business/licences", {
          params: { path: { organizationId: studio.organizationId } },
          body: {
            tradeId: item.trade.id,
            licenceType: licenceType.trim(),
            number: number.trim(),
            holderName: holder.trim(),
            expiresOn: expiresOn ?? "",
            photoMediaId,
          },
        }),
      );
    },
    onSuccess: async () => {
      setNumber("");
      setFile(null);
      setEditing(false);
      await queryClient.invalidateQueries({ queryKey: ["business-licences", studio.organizationId] });
    },
  });

  const status = current ? statusLabel[current.status] : null;
  const canSend = licenceType.trim() && number.trim() && holder.trim() && expiresOn;
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (canSend) submit.mutate();
  };
  const code = submit.error instanceof ProMarketApiError ? submit.error.code : "";

  return (
    <Card as="section" aria-labelledby={`licence-${item.trade.id}`}>
      <div className="tp-row" style={{ justifyContent: "space-between" }}>
        <h2 id={`licence-${item.trade.id}`}>רישיון · {item.trade.name}</h2>
        {status && <Chip tone={status.tone}>{status.text}</Chip>}
      </div>
      {!current && (
        <p className="tp-muted">
          התחום הזה דורש רישיון.{" "}
          {requiredForListing
            ? "בלי רישיון מאושר העסק לא יופיע בחיפוש."
            : "אחרי אישור יופיע בעמוד העסק הסימון ״מורשה״."}
        </p>
      )}
      {current && (
        <p className="tp-muted">
          {current.licenceType} · מספר <span dir="ltr">{current.numberMasked}</span> · <bdi>{current.holderName}</bdi> ·
          תוקף עד {dayText(current.expiresOn)}
        </p>
      )}
      {current?.status === "pending" && (
        <p className="tp-muted">צוות ProMarket בודק את הרישיון מול הגורם המסדיר, בדרך כלל תוך יומיים.</p>
      )}
      {current?.status === "rejected" && current.decisionNote && (
        <Banner tone="warning" icon="info">
          <bdi>{current.decisionNote}</bdi>
        </Banner>
      )}
      {current?.status === "expired" && (
        <Banner tone="warning" icon="info">
          תוקף הרישיון הסתיים והסימון ״מורשה״ הוסר. שלחו רישיון מחודש.
        </Banner>
      )}
      {!editing && current?.status !== "pending" && (
        <Button variant="secondary" onClick={() => setEditing(true)}>
          {current?.status === "approved" ? "שליחת חידוש" : "שליחת רישיון"}
        </Button>
      )}
      {editing && (
        <form className="tp-stack" onSubmit={onSubmit} noValidate>
          <Field
            label="סוג הרישיון"
            required
            error={hasCode(submit.error, "licence.type_invalid") ? errors["licence.type_invalid"] : undefined}
          >
            <Input value={licenceType} onChange={(event) => setLicenceType(event.target.value)} maxLength={60} />
          </Field>
          <Field
            label="מספר רישיון"
            required
            help="נשמר מוצפן ונראה רק לצוות ProMarket."
            error={
              hasCode(submit.error, "licence.number_invalid", "licence.number_required") ? errors[code] : undefined
            }
          >
            <Input value={number} onChange={(event) => setNumber(event.target.value)} dir="ltr" maxLength={20} />
          </Field>
          <Field
            label="שם בעל הרישיון"
            required
            error={hasCode(submit.error, "licence.holder_invalid") ? errors["licence.holder_invalid"] : undefined}
          >
            <Input value={holder} onChange={(event) => setHolder(event.target.value)} maxLength={80} />
          </Field>
          <Field
            label="תוקף עד"
            required
            error={
              hasCode(submit.error, "licence.expiry_required", "licence.expired", "licence.expiry_too_far")
                ? errors[code]
                : undefined
            }
          >
            <DateInput value={expiresOn} onChange={setExpiresOn} />
          </Field>
          <Field label="תמונה של הרישיון" help="לא חובה. התמונה פרטית: רק אתם וצוות ProMarket רואים אותה.">
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </Field>
          {submit.isError && !errors[code] && (
            <Banner tone="danger" icon="info">
              {errorMessage(submit.error, "לא הצלחנו לשלוח את הרישיון. נסו שוב.")}
            </Banner>
          )}
          {submit.isError && errors[code] && !/number|type|holder|expir/.test(code) && (
            <Banner tone="danger" icon="info">
              {errors[code]}
            </Banner>
          )}
          <Button type="submit" loading={submit.isPending} disabled={!canSend}>
            שליחה לבדיקה
          </Button>
        </form>
      )}
    </Card>
  );
}
