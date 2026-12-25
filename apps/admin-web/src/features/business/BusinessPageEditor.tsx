import { useEffect } from "react";
import { useLocation } from "react-router";
import { errorMessage } from "../../api/errors";
import { Banner, ButtonLink, EmptyState, Skeleton } from "../../shared/design-system";
import { useStudio } from "../console/studio";
import styles from "./business.module.css";
import { publicPageUrl, useBusinessPage } from "./businessPage";
import { ContactSection, HoursSection } from "./ContactHoursSections";
import { AreasSection, DetailsSection, ListingStatus, PagePreview, PicturesSection, PricesSection } from "./sections";

/**
 * `/o/:slug/business` (docs/51 section 3.2 "Business page", task M-2 console): the owner edits the page (details,
 * trades and cities, price lines, pictures of work), sees why it is or is not in the directory (rule R-1) with links
 * to verification and plans, publishes or hides it, and previews it as a customer sees it at 360 px. On a computer the
 * status and the preview stay beside the editor; on a phone they come first and last.
 */
export function BusinessPageEditor() {
  const studio = useStudio();
  const page = useBusinessPage();
  const { hash } = useLocation();

  // Links from the status panel and the checklist name a section (#areas); scroll to it once the page is drawn.
  useEffect(() => {
    if (!page.data || !hash) return;
    document.getElementById(hash.slice(1))?.scrollIntoView?.({ block: "start" });
  }, [hash, page.data]);

  if (!studio.can("marketplace.page.edit")) {
    return (
      <EmptyState title="רק בעלי העסק עורכים את דף העסק" titleAs="h1" icon="shield">
        בקשו מבעלי העסק לעדכן את הדף.
      </EmptyState>
    );
  }

  const header = (
    <header className="tp-row" style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
      <div>
        <span className="tp-eyebrow">{studio.displayName}</span>
        <h1>דף העסק</h1>
      </div>
      {page.data?.listing.listed && publicPageUrl(page.data.slug) && (
        <a
          className="tp-btn tp-btn--secondary tp-btn--sm"
          href={publicPageUrl(page.data.slug)!}
          target="_blank"
          rel="noreferrer"
        >
          לעמוד הציבורי
        </a>
      )}
    </header>
  );

  if (page.isError) {
    return (
      <>
        {header}
        <Banner tone="danger" icon="info">
          {errorMessage(page.error, "לא הצלחנו לטעון את דף העסק. נסו שוב.")}
        </Banner>
      </>
    );
  }

  if (!page.data) {
    return (
      <>
        {header}
        <div className={styles.layout} aria-busy="true">
          <div className={styles.editor}>
            <Skeleton height={120} />
            <Skeleton height={320} />
          </div>
          <Skeleton height={480} />
        </div>
      </>
    );
  }

  const data = page.data;
  const fresh = data.version === "0" && data.trades.length === 0 && data.pictureCount === 0;

  return (
    <>
      {header}
      {fresh && (
        <Banner tone="info" icon="info">
          <span>
            עמוד חדש? אפשר למלא אותו שלב אחר שלב.{" "}
            <ButtonLink to={`/o/${studio.slug}/start`} size="sm" variant="ghost">
              למדריך ההקמה
            </ButtonLink>
          </span>
        </Banner>
      )}
      <div className={styles.layout}>
        <div className={styles.editor}>
          <ListingStatus page={data} />
          {/* Keyed by version and name: a save elsewhere (another tab, the onboarding) resets the form to it. */}
          <div id="details" className={styles.anchor}>
            <DetailsSection key={`${data.version}-${data.displayName}`} page={data} />
          </div>
          <div id="areas" className={styles.anchor}>
            <AreasSection
              key={`${data.trades.map((t) => t.id).join()}|${data.cities.map((c) => c.id).join()}`}
              page={data}
            />
          </div>
          <div id="contact" className={styles.anchor}>
            <ContactSection />
          </div>
          <div id="hours" className={styles.anchor}>
            <HoursSection />
          </div>
          <div id="prices" className={styles.anchor}>
            <PricesSection key={data.version} page={data} />
          </div>
          <div id="pictures" className={styles.anchor}>
            <PicturesSection />
          </div>
        </div>
        <aside className={styles.aside} aria-label="תצוגה מקדימה">
          <PagePreview page={data} />
        </aside>
      </div>
    </>
  );
}
