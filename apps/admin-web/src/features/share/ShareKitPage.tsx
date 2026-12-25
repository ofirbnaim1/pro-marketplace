import { useState } from "react";
import { Link } from "react-router";
import { Banner, Button, ButtonLink, Card, Skeleton, useToast } from "../../shared/design-system";
import { CopyLink } from "../../shared/CopyLink";
import { publicPageUrl, useBusinessPage } from "../business/businessPage";
import { useStudio } from "../console/studio";
import { QrCode } from "../security/QrCode";
import styles from "./share.module.css";
import { badgeHtml, badgeLine, qrPngBlob, useBusinessRating, whatsappHref, whatsappText } from "./share";

/**
 * "שיתוף הדף", `/o/:slug/share` (task OPS-2): everything a professional needs to market their own page without
 * anyone's help: the link, a WhatsApp message, a QR code to print or stick on a vehicle, a "rated on ProMarket" badge
 * for a website or a signature, and the shortcut to ask past customers for a review.
 */
export function ShareKitPage() {
  const studio = useStudio();
  const page = useBusinessPage();
  const rating = useBusinessRating();
  const url = publicPageUrl(studio.slug);

  return (
    <div className={styles.page}>
      <header>
        <span className="tp-eyebrow">{studio.displayName}</span>
        <h1 className={styles.title}>שיתוף הדף</h1>
        <p className="tp-muted">
          הדף שלכם הוא כרטיס הביקור שלכם. שלחו אותו, הדפיסו אותו והדביקו אותו, כדי שלקוחות ימצאו אתכם.
        </p>
      </header>

      {page.data && !page.data.listing.listed && (
        <Banner tone="info" icon="info">
          הדף עוד לא מופיע בחיפוש, ולכן הקישור עשוי להיפתח רק אחרי שהעסק יאומת ויושלם.{" "}
          <Link to={`/o/${studio.slug}/business`}>להשלמת הדף</Link>
        </Banner>
      )}

      {!url ? (
        <Banner tone="warning" icon="info">
          כתובת אתר הלקוחות עוד לא הוגדרה בסביבה הזו, ולכן אי אפשר להכין קישור לשיתוף.
        </Banner>
      ) : page.isPending ? (
        <Skeleton height={220} />
      ) : (
        <ShareCards url={url} name={page.data?.displayName ?? studio.displayName} rating={rating.data} />
      )}
    </div>
  );
}

function ShareCards({
  url,
  name,
  rating,
}: {
  url: string;
  name: string;
  rating: { count: number; overall: number | null } | undefined;
}) {
  const studio = useStudio();
  const toast = useToast();
  const message = whatsappText(name, url);
  const line = badgeLine(rating);
  const html = badgeHtml(url, line);
  const [htmlCopied, setHtmlCopied] = useState(false);
  const [saving, setSaving] = useState(false);

  const copyHtml = async () => {
    try {
      await navigator.clipboard.writeText(html);
      setHtmlCopied(true);
    } catch {
      setHtmlCopied(false);
    }
  };

  const downloadQr = async () => {
    setSaving(true);
    try {
      const blob = await qrPngBlob(url);
      const href = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = href;
      link.download = `promarket-qr-${studio.slug}.png`;
      link.click();
      URL.revokeObjectURL(href);
    } catch {
      toast.show({ tone: "danger", message: "לא הצלחנו להכין את קובץ ה־QR. נסו שוב." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Card as="section" aria-labelledby="share-link" className={styles.card}>
        <h2 id="share-link" className={styles.cardTitle}>
          קישור לדף
        </h2>
        <CopyLink link={url} label="הקישור לדף העסק" note="הקישור קבוע: אפשר לשתף אותו בכל מקום." />
        <div className="tp-row">
          <a className="tp-btn" href={whatsappHref(message)} target="_blank" rel="noreferrer">
            שליחה בוואטסאפ
          </a>
          <ButtonLink to={`/o/${studio.slug}/reviews?tab=requests`} variant="secondary" icon="star">
            בקשת ביקורת מלקוח
          </ButtonLink>
        </div>
        <p className="tp-caption tp-muted">ההודעה בוואטסאפ: ״{message}״</p>
      </Card>

      <Card as="section" aria-labelledby="share-qr" className={styles.card}>
        <h2 id="share-qr" className={styles.cardTitle}>
          קוד QR להדפסה
        </h2>
        <div className={styles.qrRow}>
          <QrCode value={url} label="קוד QR שפותח את דף העסק" />
          <div className={styles.qrText}>
            <p>אפשר להדפיס על כרטיס ביקור, שלט או מדבקה לרכב. מי שמצלם אותו מגיע ישר לדף.</p>
            <Button variant="secondary" icon="image" loading={saving} onClick={() => void downloadQr()}>
              הורדת QR כתמונה
            </Button>
          </div>
        </div>
      </Card>

      <Card as="section" aria-labelledby="share-badge" className={styles.card}>
        <h2 id="share-badge" className={styles.cardTitle}>
          תג ״מדורגים ב־ProMarket״
        </h2>
        <p className="tp-muted">הדביקו באתר, בחתימת המייל או בפרופיל. הדירוג מתעדכן בכל פעם שמעתיקים אותו מחדש.</p>
        <p className={styles.badge} data-testid="badge-preview">
          {line}
        </p>
        <label className="tp-label" htmlFor="badge-html">
          קוד להדבקה
        </label>
        <textarea id="badge-html" className={`tp-input tp-ltr ${styles.code}`} readOnly value={html} rows={4} />
        <div className="tp-row">
          <Button variant="secondary" icon={htmlCopied ? "check" : "share"} onClick={() => void copyHtml()}>
            {htmlCopied ? "הקוד הועתק" : "העתקת הקוד"}
          </Button>
        </div>
      </Card>
    </>
  );
}
