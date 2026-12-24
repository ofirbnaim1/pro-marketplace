import { useQuery } from "@tanstack/react-query";
import { unwrap } from "@promarket/api-client";
import { useState } from "react";
import { useApi } from "../../api/ApiProvider";
import { Card, Chip, IconButton, LinkRows, ProgressBar, type LinkRowItem } from "../../shared/design-system";
import { useStudio } from "../console/studio";

interface Step {
  key: string;
  title: string;
  hint: string;
  path: string;
  done: boolean;
  /** Not needed to start: listed last and marked as able to wait. */
  later?: boolean;
}

const dismissKey = (organizationId: string) => `promarket.setup-checklist.dismissed.${organizationId}`;

function readDismissed(organizationId: string): boolean {
  try {
    return window.localStorage.getItem(dismissKey(organizationId)) === "1";
  } catch {
    return false;
  }
}

function writeDismissed(organizationId: string) {
  try {
    window.localStorage.setItem(dismissKey(organizationId), "1");
  } catch {
    // Storage blocked: the checklist closes for this visit only.
  }
}

/**
 * The owner's first hour (board #584, PL-3): the generic steps of a new organization, each read from a list the
 * console already loads, so it needs no endpoint of its own. The studio steps (class types, weekly classes, passes,
 * first booking, room) went with the studio vertical (docs/57 SR-2). It shows only to whoever manages the studio's
 * settings, hides once every step is done or the owner closes it (per studio, in this browser), and stays out of the
 * way when a read fails: it is a guide, not a gate.
 */
export function SetupChecklist() {
  const studio = useStudio();
  const [dismissed, setDismissed] = useState(() => readDismissed(studio.organizationId));
  if (!studio.can("organization.settings.manage") || dismissed) return null;
  return (
    <Steps
      onDismiss={() => {
        writeDismissed(studio.organizationId);
        setDismissed(true);
      }}
    />
  );
}

function Steps({ onDismiss }: { onDismiss: () => void }) {
  const api = useApi();
  const { organizationId, slug } = useStudio();
  const brand = useQuery({
    queryKey: ["studio", organizationId, "brand"],
    queryFn: () =>
      unwrap(api.GET("/api/v1/organizations/{organizationId}/brand", { params: { path: { organizationId } } })),
  });
  const organization = useQuery({
    queryKey: ["studio", organizationId, "organization"],
    queryFn: () => unwrap(api.GET("/api/v1/organizations/{organizationId}", { params: { path: { organizationId } } })),
  });
  const people = useQuery({
    queryKey: ["studio", organizationId, "people", "setup-checklist"],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/organizations/{organizationId}/people", {
          params: { path: { organizationId }, query: { status: "active", limit: 1 } },
        }),
      ),
  });

  const reads = [brand, organization, people];
  if (reads.some((read) => read.isError)) return null;
  if (reads.some((read) => !read.data)) return null;

  const base = `/o/${slug}`;
  // In the order they are best done: the join link before the people it brings, the brand after them.
  const steps: Step[] = [
    {
      key: "details",
      title: "פרטי הסטודיו",
      hint: "השם, השפה ואזור הזמן",
      path: `${base}/settings#settings-studio`,
      done: true, // The sign-up asks for them, so a studio always starts with this one done.
    },
    {
      key: "join-link",
      title: "קישור הצטרפות",
      hint: "קישור אחד לשלוח בקבוצת הסטודיו",
      path: `${base}/invitations`,
      done: organization.data!.joinLinkEnabled,
    },
    {
      key: "people",
      title: "לקוחות",
      hint: "ייבוא מקובץ, הזמנה או הצטרפות בקישור",
      path: `${base}/people/import`,
      done: people.data!.items.length > 0,
    },
    {
      key: "brand",
      title: "לוגו וצבעים",
      hint: "מה שהלקוחות רואים באפליקציה",
      path: `${base}/settings#settings-brand`,
      done: brand.data!.customized,
      later: true,
    },
  ];

  const doneCount = steps.filter((step) => step.done).length;
  if (doneCount === steps.length) return null;

  // What is left comes first, in the order it is best done; what is done follows, so the next step is on top.
  const ordered = [...steps.filter((step) => !step.done), ...steps.filter((step) => step.done)];
  const items: LinkRowItem[] = ordered.map((step) => ({
    key: step.key,
    title: step.title,
    meta: step.hint,
    aside: step.done ? <Chip tone="success">בוצע</Chip> : step.later ? <Chip>אפשר אחר כך</Chip> : undefined,
    to: step.path,
  }));

  return (
    <Card as="section" aria-labelledby="setup-checklist" className="tp-stack">
      <div className="tp-row" style={{ justifyContent: "space-between", alignItems: "flex-start", flexWrap: "nowrap" }}>
        <div className="tp-stack" style={{ gap: 4, minWidth: 0 }}>
          <h2 id="setup-checklist">מכינים את הסטודיו</h2>
          <p className="tp-caption">
            {doneCount} מתוך {steps.length} שלבים. הבא בתור: {ordered[0]!.title}.
          </p>
        </div>
        <IconButton icon="close" label="סגירת רשימת ההכנה" size="sm" onClick={onDismiss} />
      </div>
      <ProgressBar value={doneCount} max={steps.length} label="ההתקדמות בהכנת הסטודיו" tone="sage" />
      <LinkRows label="שלבי ההכנה" items={items} />
    </Card>
  );
}
