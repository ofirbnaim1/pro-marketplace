import { useState } from "react";
import { useLocation } from "react-router";
import { NotFoundPage } from "../../app/NotFoundPage";
import { useStudioPath } from "../../app/studioPath";
import { Button } from "../../shared/design-system";
import { LoadError } from "../member/StudioGate";
import { InviteHeader } from "./InviteHeader";
import { PublicFrame, PublicSkeleton, StudioNotFound } from "./PublicFrame";
import { isNotFound, usePublicStudio, type PublicStudio } from "./publicStudio";
import { ReserveSheet } from "./ReserveSheet";
import styles from "./public.module.css";

/**
 * The business's public page, `/s/<slug>/` for a visitor (docs/37 section 4.1): the cover, logo and name, and joining.
 * It becomes the business page of docs/52.
 */
export function PublicStudioPage() {
  const slug = useStudioPath();
  if (!slug) return <NotFoundPage />;
  return <PublicStudioView slug={slug} />;
}

function PublicStudioView({ slug }: { slug: string }) {
  const studio = usePublicStudio(slug);
  if (studio.isPending) return <PublicSkeleton />;
  if (studio.isError) {
    return isNotFound(studio.error) ? (
      <StudioNotFound />
    ) : (
      <PublicFrame studio={null}>
        <LoadError error={studio.error} onRetry={() => void studio.refetch()} />
      </PublicFrame>
    );
  }
  return <StudioView studio={studio.data} />;
}

function StudioView({ studio }: { studio: PublicStudio }) {
  const location = useLocation();
  // Back from signing in with `?reserve=1`: the join sheet opens again.
  const [joining, setJoining] = useState(() => new URLSearchParams(location.search).has("reserve"));

  return (
    <PublicFrame studio={studio}>
      <InviteHeader slug={studio.slug} />
      <section className={`tp-hero ${styles.studioHero}`} aria-labelledby="public-studio-title">
        {studio.coverUrl && <img className="tp-hero__photo" src={studio.coverUrl} alt="" />}
        <div className="tp-hero__body">
          <div className="tp-hero__text">
            <h1 id="public-studio-title" className="tp-hero__title">
              <bdi>{studio.name}</bdi>
            </h1>
          </div>
        </div>
      </section>

      {studio.openJoin && (
        <div className={styles.actions}>
          <Button size="lg" block onClick={() => setJoining(true)}>
            הצטרפות
          </Button>
        </div>
      )}
      <ReserveSheet
        open={joining}
        onClose={() => setJoining(false)}
        studio={studio}
        title={`הצטרפות ל${studio.name}`}
        returnTo="/"
      />
    </PublicFrame>
  );
}
