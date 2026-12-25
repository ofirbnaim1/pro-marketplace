import { NavTabs, type NavTab } from "../../shared/design-system";
import { isTeamPlan } from "../console/ConsoleLayout";
import { useStudio } from "../console/studio";

/**
 * The team's three pages as one group under the menu's "הצוות": the members, the invitations and, on the Team plan,
 * the roles. Each tab shows only to a member who may open it.
 */
export function TeamTabs() {
  const studio = useStudio();
  const tabs: NavTab[] = [{ to: `/o/${studio.slug}`, label: "חברי הצוות" }];
  if (studio.can("members.invite.staff")) tabs.push({ to: `/o/${studio.slug}/invitations`, label: "הזמנות" });
  if (isTeamPlan(studio)) tabs.push({ to: `/o/${studio.slug}/roles`, label: "תפקידים" });
  if (tabs.length === 1) return null;
  return <NavTabs tabs={tabs} label="ניהול הצוות" />;
}
