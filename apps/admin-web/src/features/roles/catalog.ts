import type { Schemas } from "@promarket/api-client";

/**
 * The four system roles' fixed ids (migration 0005, docs/27 section 3.2). Phase 2 has no custom roles (A-1), so the
 * role editor can name a role without asking the API first.
 */
export const systemRoleIds: Record<Schemas["Role"], string> = {
  owner: "00000000-0000-7000-8000-000000000001",
  admin: "00000000-0000-7000-8000-000000000002",
  staff: "00000000-0000-7000-8000-000000000003",
  client: "00000000-0000-7000-8000-000000000004",
};

/** What each permission allows, in Hebrew (docs/27 section 3.1). Keys the app does not know show as they are. */
const permissionLabels: Record<string, string> = {
  "organization.view": "צפייה בפרטי העסק",
  "organization.settings.manage": "עריכת הגדרות העסק",
  "members.view": "צפייה ברשימת החברים",
  "members.invite.staff": "הזמנת צוות ולקוחות, וניהול קישור ההצטרפות",
  "members.invite.admin": "הזמנת מנהלים",
  "members.manage": "השעיה, הסרה ושינוי תפקיד של חברים בתפקיד נמוך יותר",
  "roles.manage": "ניהול תפקידים",
  "audit.view": "צפייה ביומן הפעולות",
  "people.view": "צפייה בלקוחות",
  "people.manage": "הוספה ועריכה של לקוחות ופרטי קשר",
  "people.merge": "איחוד רשומות כפולות",
  "people.export": "ייצוא הנתונים של לקוח",
  "people.erase": "מחיקת הנתונים של לקוח",
  "consent.manage": "רישום הסכמות בשם לקוחות",
  "ownership.transfer": "העברת הבעלות על העסק",
};

export function permissionLabel(key: string): string {
  return permissionLabels[key] ?? key;
}

const catalogOrder = Object.keys(permissionLabels);

/** The catalog's order (studio, members, roles, audit, people, consent, ownership); keys the app does not know last. */
export function inCatalogOrder(keys: readonly string[]): string[] {
  const rank = (key: string) => (catalogOrder.includes(key) ? catalogOrder.indexOf(key) : catalogOrder.length);
  return [...keys].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}
