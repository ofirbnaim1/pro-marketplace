import { ProMarketApiError, TurnstileError } from "@promarket/api-client";

/** Messages for the Problem codes a member can meet (contract, `components.responses`). */
const messages: Record<string, string> = {
  "account.disabled": "החשבון הזה הושבת. לפרטים פנו לעסק.",
  "account.email_not_verified": "צריך לאמת את כתובת האימייל כדי להמשיך. קוד האימות נשלח לתיבת האימייל.",
  "membership.suspended": "החברות שלכם בעסק מושעית. לפרטים פנו לעסק.",
  "organization.suspended": "העסק לא פעיל כרגע.",
  "invitation.not_found": "ההזמנה לא נמצאה, פג תוקפה או בוטלה. בקשו מהעסק הזמנה חדשה.",
  "invitation.expired": "פג התוקף של ההזמנה. בקשו מהעסק הזמנה חדשה.",
  "invitation.email_mismatch": "ההזמנה נשלחה לכתובת אימייל אחרת. התחברו עם הכתובת שאליה היא נשלחה.",
  "person.not_found": "לא מצאנו את הרשומה שלכם בעסק. פנו לעסק.",
  "person.read_only": "הרשומה שלכם בעסק לא פעילה. פנו לעסק.",
  // Deleting the login (docs/32 section 9).
  "auth.step_up_required": "הפעולה הזו דורשת אימות זהות מחדש. התחברו שוב ונסו שוב.",
  "account.confirmation_mismatch": "כתובת האימייל לא תואמת לחשבון. כתבו אותה בדיוק כפי שהיא מופיעה בחשבון.",
  // Cloudflare Turnstile on the forms (OPS-1).
  "captcha.required": "לא הצלחנו לוודא שאתם לא רובוט. רעננו את הדף ונסו שוב.",
  "captcha.failed": "בדיקת האבטחה נכשלה. נסו שוב.",
  "captcha.unavailable": "בדיקת האבטחה לא זמינה כרגע. נסו שוב בעוד כמה דקות.",
  "permission.denied": "אין לכם הרשאה לפעולה הזו.",
  "auth.mfa_required":
    "לחשבון שלכם יש תפקיד ניהול בעסק, ולכן נדרש אימות דו־שלבי. הפעילו אותו באפליקציית ניהול העסק, במסך אבטחת החשבון, ואז חזרו לכאן.",
  // Notification preferences (docs/30 section 7).
  "preferences.inbox_required": "תיבת ההודעות באפליקציה תמיד פעילה, ואי אפשר לכבות אותה.",
  "quietHours.invalid": "שעת הסיום של השעות השקטות צריכה להיות שונה משעת ההתחלה.",
  "join.closed": "העסק מצרף לקוחות בהזמנה בלבד. בקשו מהעסק קישור הצטרפות.",
  "terms.version_outdated": "התקנון עודכן. רעננו את הדף וקראו את הנוסח העדכני.",
  "billing.restricted": "הפעילות של העסק מושהית כרגע. אפשר עדיין לצפות במה שכבר קיים.",
};

/** The sentence for a Problem code, when the app has one. */
export function codeMessage(code: string): string | undefined {
  return messages[code];
}

/** A sentence for the person in front of the screen; never the server's English text. */
export function errorMessage(error: unknown, fallback = "לא הצלחנו להשלים את הפעולה. נסו שוב."): string {
  if (error instanceof TurnstileError) return messages["captcha.failed"]!;
  if (!(error instanceof ProMarketApiError)) return "אין חיבור לשרת. בדקו את החיבור לאינטרנט ונסו שוב.";
  if (error.status === 429) {
    const minutes = Math.max(1, Math.ceil((error.retryAfterSeconds ?? 60) / 60));
    return minutes === 1 ? "יותר מדי ניסיונות. נסו שוב בעוד דקה." : `יותר מדי ניסיונות. נסו שוב בעוד ${minutes} דקות.`;
  }
  return messages[error.code] ?? fallback;
}

export function hasCode(error: unknown, ...codes: string[]): boolean {
  return error instanceof ProMarketApiError && codes.includes(error.code);
}
