import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { unwrap, type Schemas } from "@promarket/api-client";
import { useState, type FormEvent } from "react";
import { useApi } from "../../api/ApiProvider";
import { errorMessage, hasCode } from "../../api/errors";
import { CopyLink } from "../../shared/CopyLink";
import {
  Banner,
  Button,
  ButtonLink,
  Card,
  Chip,
  type ChipTone,
  Dialog,
  Field,
  Input,
  Skeleton,
} from "../../shared/design-system";
import { useStudio } from "../console/studio";
import { shortDay } from "./reviewText";

type ReviewRequest = Schemas["ReviewRequest"];

const requestsKey = (organizationId: string) => ["review-requests", organizationId] as const;

/** "0501112233" or "+972 50 111 2233" as the digits wa.me wants: 972501112233; null when it is not a phone. */
export function whatsAppNumber(phone: string): string | null {
  let digits = phone.replace(/\D/g, "");
  if (digits.startsWith("972")) digits = digits.slice(3);
  else if (digits.startsWith("0")) digits = digits.slice(1);
  return digits.length >= 8 && digits.length <= 9 ? `972${digits}` : null;
}

export function requestMessage(businessName: string, customerName: string | null, link: string): string {
  const hello = customerName ? `שלום ${customerName}, ` : "שלום, ";
  return `${hello}תודה שבחרתם ב${businessName}. נשמח אם תכתבו ביקורת קצרה, זה ייקח דקה: ${link}`;
}

function statusOf(request: ReviewRequest): { text: string; tone: ChipTone } {
  if (request.usedAt) return { text: "נכתבה ביקורת", tone: "success" };
  if (new Date(request.expiresAt).getTime() <= Date.now()) return { text: "פג תוקף", tone: "warning" };
  return { text: "ממתינה", tone: "info" };
}

/**
 * Review requests (docs/55 section 3.2): a single-use link for a past customer's phone, shared from the
 * professional's own WhatsApp or SMS, or copied. ProMarket sends nothing itself until the WhatsApp channel (M-7).
 * Up to 20 in 30 days.
 */
export function ReviewRequests() {
  const api = useApi();
  const studio = useStudio();
  const queryClient = useQueryClient();
  const [phone, setPhone] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [created, setCreated] = useState<{ link: string; phone: string; customerName: string | null } | null>(null);

  const requests = useQuery({
    queryKey: requestsKey(studio.organizationId),
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/organizations/{organizationId}/business/review-requests", {
          params: { path: { organizationId: studio.organizationId } },
        }),
      ),
  });

  const create = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST("/api/v1/organizations/{organizationId}/business/review-requests", {
          params: { path: { organizationId: studio.organizationId } },
          body: { phone: phone.trim(), customerName: customerName.trim() || null },
        }),
      ),
    onSuccess: async (result) => {
      setCreated({ link: result.link, phone: phone.trim(), customerName: customerName.trim() || null });
      setPhone("");
      setCustomerName("");
      await queryClient.invalidateQueries({ queryKey: requestsKey(studio.organizationId) });
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (phone.trim()) create.mutate();
  };

  const full = requests.data ? requests.data.sentInWindow >= requests.data.windowLimit : false;

  return (
    <div className="tp-stack">
      <Card as="section" aria-labelledby="new-request">
        <h2 id="new-request">בקשת ביקורת חדשה</h2>
        <p className="tp-muted">
          שלחו קישור ללקוח שעבדתם איתו. הקישור תקף לשימוש אחד, למשך 30 יום, ורק עם מספר הטלפון שאליו נשלח. ליד הביקורת
          יופיע הסימון ״בהזמנת העסק״.
        </p>
        <form className="tp-stack" onSubmit={submit} noValidate>
          <div className="tp-row" style={{ alignItems: "flex-start" }}>
            <Field label="הטלפון של הלקוח" required>
              <Input
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                type="tel"
                inputMode="tel"
                dir="ltr"
                maxLength={20}
              />
            </Field>
            <Field label="שם הלקוח" help="לשימושכם בלבד, לא מתפרסם">
              <Input value={customerName} onChange={(event) => setCustomerName(event.target.value)} maxLength={40} />
            </Field>
          </div>
          {create.isError && (
            <Banner tone="danger" icon="info">
              {requestError(create.error)}
            </Banner>
          )}
          <div className="tp-row" style={{ justifyContent: "space-between" }}>
            <Button type="submit" icon="plus" loading={create.isPending} disabled={!phone.trim() || full}>
              יצירת קישור
            </Button>
            {requests.data && (
              <span className="tp-muted">
                {requests.data.sentInWindow} מתוך {requests.data.windowLimit} ב־30 הימים האחרונים
              </span>
            )}
          </div>
        </form>
      </Card>

      <section className="tp-stack" aria-labelledby="sent-requests">
        <h2 id="sent-requests">בקשות שנשלחו</h2>
        {requests.isError ? (
          <Banner tone="danger" icon="info">
            {errorMessage(requests.error, "לא הצלחנו לטעון את הבקשות. נסו שוב.")}
          </Banner>
        ) : !requests.data ? (
          <Skeleton height={100} />
        ) : requests.data.items.length === 0 ? (
          <p className="tp-muted">עוד לא נשלחו בקשות.</p>
        ) : (
          <ul className="tp-stack" style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {requests.data.items.map((request) => {
              const status = statusOf(request);
              return (
                <li key={request.id}>
                  <Card small>
                    <div className="tp-row" style={{ justifyContent: "space-between" }}>
                      <span>
                        <strong>
                          <bdi>{request.customerName ?? (request.source === "inquiry" ? "לקוח מפנייה" : "לקוח")}</bdi>
                        </strong>
                        {request.phoneLast4 && (
                          <span className="tp-muted" dir="ltr">
                            {" "}
                            ···{request.phoneLast4}
                          </span>
                        )}
                      </span>
                      <Chip tone={status.tone}>{status.text}</Chip>
                    </div>
                    <span className="tp-muted">נשלחה {shortDay(request.sentAt)}</span>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <SendDialog created={created} businessName={studio.displayName} onClose={() => setCreated(null)} />
    </div>
  );
}

function requestError(error: unknown): string {
  if (hasCode(error, "phone.invalid")) return "מספר הטלפון לא תקין. כתבו מספר ישראלי, למשל 050-2345678.";
  if (hasCode(error, "review_request.already_open")) return "ללקוח הזה כבר יש קישור פתוח.";
  if (hasCode(error, "review_request.recently_reviewed")) return "הלקוח הזה כתב ביקורת ב־90 הימים האחרונים.";
  if (hasCode(error, "review_request.limit_reached")) return "הגעתם ל־20 בקשות ב־30 יום. אפשר לשלוח עוד בהמשך.";
  return errorMessage(error, "לא הצלחנו ליצור את הקישור. נסו שוב.");
}

function SendDialog({
  created,
  businessName,
  onClose,
}: {
  created: { link: string; phone: string; customerName: string | null } | null;
  businessName: string;
  onClose: () => void;
}) {
  if (!created) return null;
  const message = requestMessage(businessName, created.customerName, created.link);
  const number = whatsAppNumber(created.phone);
  return (
    <Dialog
      open
      onClose={onClose}
      title="הקישור מוכן"
      description="שלחו אותו עכשיו: הוא מוצג פעם אחת בלבד."
      actions={
        <Button variant="secondary" onClick={onClose}>
          סיום
        </Button>
      }
    >
      <div className="tp-stack">
        {number && (
          <ButtonLink
            to={`https://wa.me/${number}?text=${encodeURIComponent(message)}`}
            target="_blank"
            rel="noopener noreferrer"
            block
            icon="share"
          >
            שליחה ב־WhatsApp
          </ButtonLink>
        )}
        {number && (
          <ButtonLink to={`sms:+${number}?&body=${encodeURIComponent(message)}`} variant="secondary" block icon="phone">
            שליחה ב־SMS
          </ButtonLink>
        )}
        <CopyLink link={created.link} label="או העתיקו את הקישור" />
      </div>
    </Dialog>
  );
}
