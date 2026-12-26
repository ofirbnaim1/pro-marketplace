import version from "../../../docs/legal/terms-version.json";

/**
 * The version of the two texts a person accepts: `version` and `effectiveDate` are set by a person in
 * docs/legal/terms-version.json when a text changes, `contentHash` is computed from the texts. The API embeds the same
 * file and refuses an acceptance of any other version (`terms.version_outdated`).
 */
export const legalVersion: { version: string; effectiveDate: string; contentHash: string } = version;

/** The Hebrew name of an acceptance's date, "25 בדצמבר 2026", for the gate and the pages. */
export function formatLegalDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const months = [
    "ינואר",
    "פברואר",
    "מרץ",
    "אפריל",
    "מאי",
    "יוני",
    "יולי",
    "אוגוסט",
    "ספטמבר",
    "אוקטובר",
    "נובמבר",
    "דצמבר",
  ];
  return `${day} ב${months[(month ?? 1) - 1]} ${year}`;
}
