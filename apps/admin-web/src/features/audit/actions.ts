/**
 * The audit actions the API writes, in Hebrew (docs/26 section 8, docs/27 section 7, docs/29 sections 4 to 16).
 * Unknown ones show as sent. The studio actions (classes, bookings, passes, rooms, buddies, health declarations)
 * left with the studio vertical (docs/57); ProMarket has no records of them.
 */
const actionLabels: Record<string, string> = {
  "organization.created": "פתיחת העסק",
  "organization.updated": "עדכון הגדרות העסק",
  "organization.suspended": "השעיית העסק",
  "organization.reactivated": "החזרת העסק לפעילות",
  "organization.viewed_by_operator": "צפייה של צוות ProMarket",
  "membership.created": "הצטרפות לעסק",
  "membership.joined_via_link": "הצטרפות בקישור",
  "membership.role_changed": "שינוי תפקיד",
  "membership.suspended": "השעיה",
  "membership.reactivated": "החזרה לפעילות",
  "membership.removed": "הסרה מהעסק",
  "invitation.created": "יצירת הזמנה",
  "invitation.accepted": "קבלת הזמנה",
  "invitation.revoked": "ביטול הזמנה",
  "join_link.rotated": "החלפת קישור ההצטרפות",
  "join_link.disabled": "כיבוי קישור ההצטרפות",
  "person.created": "הוספת אדם",
  "person.updated": "עדכון פרטי אדם",
  "person.archived": "העברת אדם לארכיון",
  "person.erased": "מחיקת פרטי אדם",
  "person.exported": "ייצוא פרטי אדם",
  "person.merged": "איחוד כפילות",
  "duplicate.resolved": "סימון כפילות כטופלה",
  "consent.recorded": "רישום הסכמה",
  "ownership.transfer_started": "הצעה להעברת בעלות",
  "ownership.transfer_cancelled": "ביטול העברת בעלות",
  "ownership.transfer_declined": "דחיית העברת בעלות",
  "ownership.transferred": "העברת בעלות",
  "ownership.transferred_by_operator": "העברת בעלות על ידי צוות ProMarket",
  // Boards #253 to #471: written by the API but missing here, so the log showed the raw key (board #481 sweep).
  "account.created": "פתיחת חשבון",
  "account.deleted": "מחיקת חשבון",
  "membership.joined_via_public_page": "הצטרפות מהדף הציבורי",
  "people.imported": "ייבוא לקוחות",
  "person.tagged": "הוספת תגית לאדם",
  "person.untagged": "הסרת תגית מאדם",
  "tag.created": "הוספת תגית",
  "tag.updated": "עדכון תגית",
  "tag.deleted": "מחיקת תגית",
  "brand.updated": "עדכון המיתוג",
  "media.uploaded": "העלאת תמונה",
  "media.removed": "הסרת תמונה",
  "public_page.updated": "עדכון הדף הציבורי",
  "announcement.sent": "שליחת הודעה לעסק",
  "template.changed": "עדכון נוסח הודעה",
  "notification_settings.updated": "עדכון הגדרות ההתראות",
  "preference.changed": "שינוי העדפות התראות",
  "push_subscription.created": "הפעלת התראות בטלפון",
  "push_subscription.deleted": "כיבוי התראות בטלפון",
  "billing_account.updated": "עדכון פרטי החיוב",
  // Written through a variable, so a grep for literals missed them; found by [K] with SELECT DISTINCT on dev.
  "marketing.link.created": "יצירת קישור שיתוף",
  "person.note.added": "הוספת הערה לאדם",
  "person.note.deleted": "מחיקת הערה",
};

export function actionLabel(action: string): string {
  return actionLabels[action] ?? action;
}
