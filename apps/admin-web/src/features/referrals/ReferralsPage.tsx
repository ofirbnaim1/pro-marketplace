import { errorMessage } from "../../api/errors";
import { Button, ButtonLink, Card, Chip, EmptyState, Icon, Skeleton } from "../../shared/design-system";
import { CopyLink } from "../../shared/CopyLink";
import { useStudio } from "../console/studio";
import {
  referralLink,
  referralMessage,
  statusLabels,
  statusTones,
  useReferrals,
  whatsAppShareLink,
  type ReferralOverview,
} from "./referral";
import styles from "./referrals.module.css";

const dateFormat = new Intl.DateTimeFormat("he-IL", { day: "numeric", month: "short", year: "numeric" });

/**
 * "הזמנת בעלי מקצוע", `/o/:slug/referrals` (GROW-2, docs/53 section 8): the business's own invite link, a way to copy
 * or send it on WhatsApp, and the businesses that came with it, by name and status only. When an invited business
 * pays its first month, both get a free month (up to 12 a year for the one who invites).
 */
export function ReferralsPage() {
  const { organizationId } = useStudio();
  const referrals = useReferrals(organizationId);

  return (
    <div className={styles.page}>
      <header>
        <span className="tp-eyebrow">ProMarket</span>
        <h1 className={styles.title}>הזמנת בעלי מקצוע</h1>
      </header>
      {referrals.isPending ? (
        <Skeleton height={220} />
      ) : referrals.isError ? (
        <EmptyState
          icon="info"
          title="לא הצלחנו לטעון את ההזמנות"
          action={
            <Button variant="secondary" onClick={() => void referrals.refetch()}>
              נסו שוב
            </Button>
          }
        >
          {errorMessage(referrals.error, "בדקו את החיבור לאינטרנט ונסו שוב.")}
        </EmptyState>
      ) : (
        <>
          <InviteCard overview={referrals.data} />
          <Invited overview={referrals.data} />
        </>
      )}
    </div>
  );
}

function InviteCard({ overview }: { overview: ReferralOverview }) {
  const link = referralLink(window.location.origin, overview.code);
  return (
    <Card as="section" aria-labelledby="invite-title" className={styles.card}>
      <div className={styles.intro}>
        <span className={styles.tile} aria-hidden="true">
          <Icon name="users" />
        </span>
        <div className={styles.introText}>
          <h2 id="invite-title" className={styles.cardTitle}>
            מכירים בעל מקצוע טוב? תזמינו אותו
          </h2>
          <p className="tp-muted">
            כשהעסק שהזמנתם ישלם את החודש הראשון, תקבלו חודש חינם והוא יקבל חודש חינם. עד {overview.capPerYear} חודשי
            חינם בשנה.
          </p>
        </div>
      </div>
      <ol className={styles.steps}>
        <li>שולחים את הקישור בוואטסאפ או בהודעה.</li>
        <li>הוא פותח עסק ב־ProMarket מהקישור.</li>
        <li>אחרי התשלום הראשון שלו, החודש החינם מתווסף למנוי שלכם.</li>
      </ol>
      <CopyLink link={link} label="הקישור שלכם" note="הקישור קבוע: אפשר לשתף אותו שוב ושוב." />
      <div className={styles.share}>
        <ButtonLink
          to={whatsAppShareLink(referralMessage(link))}
          target="_blank"
          rel="noopener noreferrer"
          icon="share"
          block
        >
          שליחה ב־WhatsApp
        </ButtonLink>
      </div>
      <p className="tp-caption tp-muted">
        קיבלתם {overview.creditsThisYear} מתוך {overview.capPerYear} חודשי חינם ב־12 החודשים האחרונים.
      </p>
    </Card>
  );
}

function Invited({ overview }: { overview: ReferralOverview }) {
  return (
    <section aria-labelledby="invited-title" className={styles.list}>
      <h2 id="invited-title" className={styles.sectionTitle}>
        עסקים שהזמנתם
      </h2>
      {overview.invited.length === 0 ? (
        <p className="tp-muted">עוד לא הצטרף עסק מהקישור שלכם. כשיצטרף, הוא יופיע כאן עם הסטטוס שלו.</p>
      ) : (
        <ul className={styles.rows}>
          {overview.invited.map((invite) => (
            <li key={`${invite.businessName}-${invite.joinedAt}`}>
              <Card small className={styles.row}>
                <span className={styles.rowText}>
                  <strong className={styles.rowName}>
                    <bdi>{invite.businessName}</bdi>
                  </strong>
                  <span className="tp-caption tp-muted">הצטרף ב־{dateFormat.format(new Date(invite.joinedAt))}</span>
                </span>
                <Chip tone={statusTones[invite.status]}>{statusLabels[invite.status]}</Chip>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
