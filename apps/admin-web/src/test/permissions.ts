/**
 * What GET /me sends for the system roles (docs/27 section 3.1), for test fixtures: the apps
 * read permissions only from the API.
 */
export const permissionsFor = {
  owner: [
    "organization.view",
    "organization.settings.manage",
    "members.view",
    "members.invite.staff",
    "members.invite.admin",
    "members.manage",
    "roles.manage",
    "audit.view",
    "people.view",
    "people.manage",
    "people.merge",
    "people.export",
    "people.erase",
    "people.import",
    "people.tags.manage",
    "people.notes.view",
    "people.notes.manage",
    "people.notes.moderate",
    "consent.manage",
    "ownership.transfer",
    "billing.view",
    "billing.manage",
  ],
  staff: [
    "organization.view",
    "members.view",
    "people.view",
    "people.manage",
    "people.notes.view",
    "people.notes.manage",
  ],
};
