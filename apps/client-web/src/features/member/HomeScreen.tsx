import { Link } from "react-router";
import { Avatar, EmptyState, IconButtonLink, initials } from "../../shared/design-system";
import { nameOf, useAccount } from "../../account/account";
import { useStudioPath } from "../../app/studioPath";
import { PublicStudioPage } from "../public/lazyPages";
import { useNow } from "./clock";
import { knownNotices } from "./InboxScreen";
import { useMyProfile } from "./myProfile";
import styles from "./member.module.css";
import { useInbox, useStudio, type Studio } from "./studio";
import { StudioNotices } from "./StudioNotices";
import { StudioSwitcher, useSwitchableStudios } from "./StudioSwitcher";
import { defaultTimeZone } from "./studioTime";

/** Good morning, afternoon or evening, by Israel's clock. */
function greeting(now: Date): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: defaultTimeZone }).format(now),
  );
  if (hour < 12) return "בוקר טוב";
  if (hour < 17) return "צהריים טובים";
  return "ערב טוב";
}

/**
 * The customer's home: a placeholder until the search for professionals lands (docs/51). A business's own app
 * (`/s/<slug>/`) shows a visitor who has not joined it the business's public page, with the join button.
 */
export function HomeScreen() {
  const studio = useStudio();
  const studioPath = useStudioPath();
  if (!studio && studioPath) return <PublicStudioPage />;
  return <Home studio={studio} />;
}

function Home({ studio }: { studio: Studio | null }) {
  const me = useAccount();
  const name = nameOf(me);
  const firstName = name.split(" ")[0];
  const now = useNow();
  const avatar = useMyProfile(studio?.id ?? "", Boolean(studio)).data?.avatarUrl;
  const switching = Boolean(useSwitchableStudios()) && studio;

  return (
    <main className={`tp-page tp-page--tabbar ${styles.screen}`}>
      <header className={styles.header}>
        <Link
          to="/profile"
          aria-label={avatar ? "הפרופיל שלי" : `${initials(name)}, הפרופיל שלי`}
          className={styles.meLink}
        >
          <Avatar name={name} src={avatar ?? undefined} size="lg" />
        </Link>
        <div className={styles.heading}>
          {switching && <StudioSwitcher studio={studio} />}
          {studio && !switching && <span className="tp-eyebrow">{studio.name}</span>}
          <h1 className={styles.title}>
            {greeting(now)}, {firstName}
          </h1>
        </div>
        {studio && <Bell studio={studio} />}
      </header>
      <StudioNotices />
      <EmptyState icon="wrench" title="ProMarket — בקרוב: חיפוש בעלי מקצוע">
        כאן יהיה אפשר לחפש בעלי מקצוע לפי תחום ועיר, לראות דירוגים של לקוחות ולפנות אליהם ישירות.
      </EmptyState>
    </main>
  );
}

/** The bell, with the count of unread notices. */
function Bell({ studio }: { studio: Studio }) {
  const inbox = useInbox(studio.id);
  const unread = inbox.data ? knownNotices(inbox.data.items).filter((item) => !item.readAt).length : 0;
  return (
    <IconButtonLink
      to="/inbox"
      icon="bell"
      label={unread === 0 ? "התראות" : unread === 1 ? "התראות, אחת חדשה" : `התראות, ${unread} חדשות`}
      count={unread}
    />
  );
}
