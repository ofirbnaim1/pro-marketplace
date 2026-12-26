import { Suspense, lazy } from "react";
import { Link } from "react-router";
import { Avatar, IconButtonLink, Skeleton, initials } from "../../shared/design-system";
import { nameOf, useAccount } from "../../account/account";
import { SearchPanel } from "../directory/SearchPanel";
import { useNow } from "./clock";
import { knownNotices } from "./InboxScreen";
import { useMyProfile } from "./myProfile";
import styles from "./member.module.css";
import { useInbox, useStudio, type Studio } from "./studio";
import { StudioNotices } from "./StudioNotices";
import { StudioSwitcher, useSwitchableStudios } from "./StudioSwitcher";
import { defaultTimeZone } from "./studioTime";

// "What happened?" loads after the greeting, so the signed-in home's first screen stays within its budget.
const ProblemIntake = lazy(() =>
  import("../directory/ProblemIntake").then((module) => ({ default: module.ProblemIntake })),
);

/** Good morning, afternoon, evening or night, by Israel's clock. */
function greeting(now: Date): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: defaultTimeZone }).format(now),
  );
  if (hour < 5) return "לילה טוב";
  if (hour < 12) return "בוקר טוב";
  if (hour < 17) return "צהריים טובים";
  if (hour < 22) return "ערב טוב";
  return "לילה טוב";
}

/**
 * The signed-in customer's home: a greeting, then the search for a professional (docs/51 section 3.1, M-3).
 */
export function HomeScreen() {
  const studio = useStudio();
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
        <Link to="/me" aria-label={avatar ? "הפרופיל שלי" : `${initials(name)}, הפרופיל שלי`} className={styles.meLink}>
          <Avatar name={name} src={avatar ?? undefined} size="lg" />
        </Link>
        <div className={styles.heading}>
          {switching && <StudioSwitcher studio={studio} />}
          {studio && !switching && (
            <span className="tp-eyebrow">
              <bdi>{studio.name}</bdi>
            </span>
          )}
          <h1 className={styles.title}>
            {greeting(now)}, {firstName}
          </h1>
        </div>
        {studio && <Bell studio={studio} />}
      </header>
      <StudioNotices />
      <Suspense fallback={<Skeleton height={420} />}>
        <ProblemIntake headingLevel={2} />
      </Suspense>
      <SearchPanel />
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
