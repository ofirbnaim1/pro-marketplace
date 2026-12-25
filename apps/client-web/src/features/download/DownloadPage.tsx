import { useEffect, useState, type ReactNode } from "react";
import { isStandalone, useInstall } from "../../app/install";
import { inAppBrowser, openInBrowserWay } from "../../app/inAppBrowser";
import { Banner, Button, ButtonLink, Card, Icon, Segmented, type IconName } from "../../shared/design-system";
import { QrCode } from "../../shared/QrCode";
import { currentDevice, iosBrowser, playStoreUrl, type Device, type IosBrowser } from "./device";
import styles from "./download.module.css";

/**
 * The download page, `/app` (docs/61 section 2). One link for every phone and computer: it opens on the steps for the
 * device it is on, and the person can switch to another. Android takes the browser's install prompt (or Google Play,
 * once the listing exists), an iPhone gets the Home Screen steps (Safari and Chrome, iOS 16.4 and up, push included),
 * a computer gets its own install and a QR code to this page for the phone. The same page is in apps/admin-web with
 * the professionals' words; keep the two in step.
 */

export interface DownloadCopy {
  /**
   * The installed app's name under its icon. Shown in `<bdi dir="rtl">`: "ProMarket ניהול" starts with a Latin letter,
   * so an automatic direction would read it as left to right and show "ניהול ProMarket".
   */
  appName: string;
  title: string;
  lead: string;
  benefits: readonly { icon: IconName; text: string }[];
  /** Where the installed app opens. */
  homePath: string;
  /** The other app's download page, for a visitor who came to the wrong one. */
  other: { text: string; link: string; href: string } | null;
}

const devices = [
  { value: "android", label: "אנדרואיד" },
  { value: "ios", label: "אייפון" },
  { value: "desktop", label: "מחשב" },
] as const;

/** Numbered steps; each step's icon shows the button to look for. */
function Steps({ steps }: { steps: readonly { icon?: IconName; text: ReactNode }[] }) {
  return (
    <ol className={styles.steps}>
      {steps.map((step, index) => (
        <li key={index}>
          <span className={styles.stepText}>{step.text}</span>
          {step.icon && (
            <span className={styles.stepIcon} aria-hidden="true">
              <Icon name={step.icon} />
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

function AndroidPanel({ copy, here }: { copy: DownloadCopy; here: boolean }) {
  const { way, prompt } = useInstall();
  const [started, setStarted] = useState(false);
  const play = playStoreUrl();
  const canPrompt = here && way === "prompt";
  const install = async () => {
    if ((await prompt()) === "accepted") setStarted(true);
  };
  if (started) {
    return (
      <Banner tone="success" icon="check">
        <strong>ההתקנה התחילה.</strong> האייקון של <bdi dir="rtl">{copy.appName}</bdi> יופיע במסך הבית בעוד כמה שניות.
      </Banner>
    );
  }
  return (
    <div className="tp-stack">
      {play && (
        <a className="tp-btn tp-btn--lg tp-btn--block" href={play} rel="noopener">
          הורדה מ-<bdi>Google Play</bdi>
        </a>
      )}
      {canPrompt ? (
        <>
          <Button size="lg" block variant={play ? "secondary" : "primary"} onClick={() => void install()}>
            {play ? "או התקנה ישירה מהדפדפן" : "התקנה בחינם"}
          </Button>
          <p className="tp-caption">ההתקנה לוקחת שנייה, לא תופסת מקום בטלפון ומתעדכנת לבד.</p>
        </>
      ) : (
        !play && (
          <Steps
            steps={[
              { text: <>פתחו את הדף בדפדפן Chrome ונגעו בתפריט ⋮ בפינת המסך.</> },
              { icon: "plus", text: <>בחרו ״התקנת אפליקציה״ או ״הוספה למסך הבית״.</> },
              {
                icon: "check",
                text: (
                  <>
                    אשרו ב״התקנה״. האייקון של <bdi dir="rtl">{copy.appName}</bdi> יופיע במסך הבית.
                  </>
                ),
              },
            ]}
          />
        )
      )}
    </div>
  );
}

const iosFirstStep: Record<IosBrowser, ReactNode> = {
  safari: <>נגעו בכפתור השיתוף בתחתית המסך.</>,
  chrome: <>נגעו בכפתור השיתוף בראש המסך, ליד שורת הכתובת.</>,
  other: <>פתחו את הדף ב-Safari ונגעו בכפתור השיתוף בתחתית המסך.</>,
};

function IosPanel({ copy, here }: { copy: DownloadCopy; here: boolean }) {
  const browser = here ? iosBrowser() : "safari";
  return (
    <div className="tp-stack">
      <Steps
        steps={[
          { icon: "share", text: iosFirstStep[browser] },
          { icon: "plus", text: <>גללו מטה ובחרו ״הוספה למסך הבית״.</> },
          {
            icon: "check",
            text: (
              <>
                נגעו ב״הוספה״. האייקון של <bdi dir="rtl">{copy.appName}</bdi> יופיע במסך הבית.
              </>
            ),
          },
        ]}
      />
      <p className="tp-caption">
        כדי לקבל התראות, פתחו את <bdi dir="rtl">{copy.appName}</bdi> מהאייקון שבמסך הבית (נדרשת גרסת <bdi>iOS 16.4</bdi>{" "}
        ומעלה). האפליקציה עדיין לא ב-<bdi>App Store</bdi>, וההתקנה מהדפדפן נותנת את אותה אפליקציה בדיוק.
      </p>
    </div>
  );
}

function DesktopPanel({ copy, here, pageUrl }: { copy: DownloadCopy; here: boolean; pageUrl: string }) {
  const { way, prompt } = useInstall();
  const [started, setStarted] = useState(false);
  const install = async () => {
    if ((await prompt()) === "accepted") setStarted(true);
  };
  return (
    <div className={styles.desktop}>
      <div className="tp-stack">
        {started ? (
          <Banner tone="success" icon="check">
            <strong>ההתקנה התחילה.</strong> <bdi dir="rtl">{copy.appName}</bdi> תיפתח בחלון משלה, ותמצאו אותה גם בתפריט
            ההתחלה.
          </Banner>
        ) : here && way === "prompt" ? (
          <>
            <Button size="lg" icon="window" onClick={() => void install()}>
              התקנה במחשב
            </Button>
            <p className="tp-caption">האפליקציה תיפתח בחלון משלה, בלי לחפש אותה בין הלשוניות.</p>
          </>
        ) : (
          <p>
            ב-<bdi>Chrome</bdi> או ב-<bdi>Edge</bdi>: לחצו על סמל ההתקנה בשורת הכתובת, או בתפריט ⋮ על ״התקנת{" "}
            <bdi dir="rtl">{copy.appName}</bdi>״.
          </p>
        )}
      </div>
      <figure className={styles.qrFigure}>
        <QrCode value={pageUrl} label={`קוד QR לדף ההורדה של ${copy.appName}`} />
        <figcaption className="tp-caption">רוצים אותה בטלפון? סרקו את הקוד במצלמה.</figcaption>
      </figure>
    </div>
  );
}

/** Inside Instagram, Facebook or TikTok an install would be the social app's: first out to the real browser. */
function OpenInBrowser({ pageUrl }: { pageUrl: string }) {
  const way = openInBrowserWay(pageUrl);
  return (
    <Banner tone="info" icon="info">
      <strong className={styles.bannerTitle}>קודם פותחים בדפדפן</strong>
      {way.kind === "android" ? (
        <div className="tp-stack">
          <span>מכאן אי אפשר להתקין. פתחו את הדף ב-Chrome והמשיכו משם.</span>
          <a className="tp-btn tp-btn--block" href={way.href}>
            פתיחה ב-<bdi>Chrome</bdi>
          </a>
        </div>
      ) : (
        <span>מכאן אי אפשר להתקין. נגעו ב-⋯ בפינת המסך, בחרו ״פתיחה בדפדפן״ והמשיכו משם.</span>
      )}
    </Banner>
  );
}

export function DownloadPage({ copy }: { copy: DownloadCopy }) {
  const here = currentDevice();
  const [device, setDevice] = useState<Device>(here);
  const pageUrl = `${window.location.origin}/app`;
  const installed = isStandalone();
  const social = inAppBrowser() !== null;

  useEffect(() => {
    document.title = `הורדת האפליקציה | ${copy.appName}`;
  }, [copy.appName]);

  return (
    <main className={`tp-page tp-page--narrow ${styles.page}`}>
      <header className={styles.hero}>
        <img className={styles.appIcon} src="/icons/icon-192.png" alt="" width={72} height={72} />
        <div className={styles.heroText}>
          <h1 className={styles.title}>{copy.title}</h1>
          <p className={styles.lead}>{copy.lead}</p>
        </div>
      </header>

      {installed ? (
        <Card as="section" className="tp-stack" aria-labelledby="download-installed">
          <h2 id="download-installed" className={styles.cardTitle}>
            האפליקציה כבר מותקנת
          </h2>
          <p className="tp-muted">אתם בתוכה עכשיו. בפעם הבאה פתחו אותה מהאייקון במסך הבית.</p>
          <ButtonLink to={copy.homePath}>למסך הראשי</ButtonLink>
        </Card>
      ) : (
        <Card as="section" className="tp-stack" aria-labelledby="download-how">
          <h2 id="download-how" className={styles.cardTitle}>
            איך מתקינים
          </h2>
          <Segmented label="סוג המכשיר" options={devices} value={device} onChange={setDevice} block />
          {social && device === here && device !== "desktop" ? (
            <OpenInBrowser pageUrl={pageUrl} />
          ) : device === "android" ? (
            <AndroidPanel copy={copy} here={device === here} />
          ) : device === "ios" ? (
            <IosPanel copy={copy} here={device === here} />
          ) : (
            <DesktopPanel copy={copy} here={device === here} pageUrl={pageUrl} />
          )}
        </Card>
      )}

      <section className="tp-stack" aria-labelledby="download-why">
        <h2 id="download-why" className={styles.cardTitle}>
          מה מקבלים באפליקציה
        </h2>
        <ul className={styles.benefits}>
          {copy.benefits.map((benefit) => (
            <li key={benefit.text}>
              <span className={styles.benefitIcon} aria-hidden="true">
                <Icon name={benefit.icon} />
              </span>
              <span>{benefit.text}</span>
            </li>
          ))}
        </ul>
      </section>

      {copy.other && (
        <p className={styles.other}>
          {copy.other.text} <a href={copy.other.href}>{copy.other.link}</a>
        </p>
      )}
    </main>
  );
}
