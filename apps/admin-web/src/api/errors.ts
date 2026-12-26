import { ProMarketApiError, TurnstileError } from "@promarket/api-client";

/** Messages for the Problem codes a member can meet (contract, `components.responses`). */
const messages: Record<string, string> = {
  "account.disabled": "החשבון הזה הושבת. לפרטים פנו לעסק.",
  "account.email_not_verified": "צריך לאמת את כתובת המייל לפני שממשיכים. חפשו את קוד האימות בתיבת המייל.",
  "membership.suspended": "החברות שלך בעסק מושעית. לפרטים פנו לעסק.",
  "organization.suspended": "העסק לא פעיל כרגע.",
  "invitation.not_found": "ההזמנה לא נמצאה. ייתכן שפג תוקפה או שבוטלה. בקשו מהעסק הזמנה חדשה.",
  "invitation.expired": "פג התוקף של ההזמנה. בקשו מהעסק הזמנה חדשה.",
  "invitation.email_mismatch": "ההזמנה נשלחה לכתובת מייל אחרת. התחברו עם הכתובת שאליה נשלחה.",
  "organization.slug_taken": "הכתובת הזו כבר תפוסה. נסו כתובת אחרת.",
  "organization.creation_limit": "אפשר לפתוח עד 3 עסקים לחשבון.",
  "organization.not_found": "העסק לא נמצא, או שאין לך גישה אליו.",
  // Cloudflare Turnstile on the forms (OPS-1).
  "captcha.required": "לא הצלחנו לאמת שאתם אנשים אמיתיים. רעננו את הדף ונסו שוב.",
  "captcha.failed": "בדיקת האבטחה נכשלה. נסו שוב.",
  "captcha.unavailable": "בדיקת האבטחה לא זמינה כרגע. נסו שוב בעוד כמה דקות.",
  "permission.denied": "אין לך הרשאה לפעולה הזו.",
  "introProductId.invalid": "המוצר שנבחר להצעה כבר לא פעיל. בחרו מוצר אחר.",
  "suggestWeeklyAt.invalid": "בחרו יום ושעה להצעה השבועית.",
  "instagramHandle.invalid": "שם המשתמש באינסטגרם לא תקין. כתבו @שם או הדביקו קישור לפרופיל.",
  "concurrency.conflict": "מישהו אחר שינה את הנתונים בינתיים. רעננו ונסו שוב.",
  "quietHours.invalid": "שעת הסיום של השעות השקטות צריכה להיות שונה משעת ההתחלה.",
  "account.confirmation_mismatch": "כתובת המייל לא תואמת לחשבון. כתבו אותה בדיוק כפי שהיא מופיעה.",
  "auth.step_up_required": "לפעולה הזו צריך לאמת שוב את הזהות: התחברו מחדש, ואחר כך נסו שוב.",
  "membership.forbidden_role_change": "אי אפשר לתת את התפקיד הזה לחבר הזה.",
  "role.exceeds_actor": "אפשר לתת רק תפקיד נמוך מהתפקיד שלך.",
  "ownership.transfer_pending": "כבר יש הצעה להעברת הבעלות שממתינה לתשובה.",
  "ownership.target_not_admin": "אפשר להעביר את הבעלות רק למנהל פעיל.",
  "ownership.transfer_not_found": "ההצעה כבר לא בתוקף.",
  "ownership.transfer_expired": "פג התוקף של ההצעה.",
  "ownership.transfer_stale": "התפקידים בעסק השתנו מאז ההצעה, ולכן היא בוטלה.",
  "billing.founders_full": "מחיר המייסדים כבר תפוס באזור שלך. אפשר לבחור במסלול המקצועי.",
  "billing.founders_needs_area": "כדי לקבל מחיר מייסדים, בחרו קודם ערי שירות בדף העסק.",
  "billing.provider_unavailable": "התשלום המקוון עוד לא פעיל. צוות ProMarket ישלח לך קישור לתשלום.",
  "billing.payment_failed": "הכרטיס נדחה. עדכנו אמצעי תשלום ונסו שוב.",
  "billing.not_active": "המנוי הסתיים. בחרו מסלול כדי להתחיל מחדש.",
  "checkout.closed": "דף התשלום הזה כבר נסגר.",
  "checkout.not_found": "דף התשלום לא נמצא, או שפג תוקפו.",
  // The operator's second factor (SEC-3).
  "operator.mfa_code_invalid": "הקוד לא נכון. בדקו את הקוד באפליקציה ונסו שוב, או הקלידו קוד שחזור.",
  "operator.mfa_locked": "יותר מדי קודים שגויים. נסו שוב בעוד כמה דקות.",
  "operator.mfa_not_enrolled": "עוד לא חוברה אפליקציית אימות.",
  "operator.mfa_not_started": "התחילו קודם את ההפעלה.",
  "operator.mfa_session_unknown": "התחברו מחדש ונסו שוב.",
  "operator.mfa_unavailable": "אי אפשר לבדוק את האימות כרגע. נסו שוב בעוד רגע.",
  "operator.mfa_step_up_required": 'לפעולה הזו צריך קוד טרי מהאפליקציה: לחצו על "אימות מחדש", ואחר כך נסו שוב.',
  "operator.mfa_required": "הזינו קוד מאפליקציית האימות כדי להמשיך.",
  "operator.mfa_enrollment_required": "מסך הצוות נפתח אחרי הפעלת אימות דו־שלבי.",
  "auth.mfa_required": "כדי לנהל את העסק צריך להפעיל בחשבון אימות דו־שלבי.",
  "terms.version_outdated": "התקנון עודכן. טענו את הדף מחדש וקראו את הנוסח הנוכחי.",
  "billing.restricted":
    "המנוי של העסק מושהה, ולכן אי אפשר להוסיף או לשנות דבר. אפשר עדיין לצפות, לייצא, לבטל הזמנות ולהסיר חברים.",
  "person.read_only": "הרשומה הזו כבר לא ניתנת לשינוי (נמחקה או אוחדה).",
  "person.erase_self": "אי אפשר למחוק את הנתונים שלך מכאן.",
  "person.has_login": "לאדם הזה כבר יש חשבון באפליקציה.",
  "person.merge_both_have_login": "לשתי הרשומות יש חשבון, ולכן אלה שני לקוחות שונים.",
  "relationship.exists": "הקשר הזה כבר רשום.",
  "relationship.self": "אי אפשר לקשר אדם לעצמו.",
  "consent.invalid": "הבחירה לא תקינה. בדקו את המטרה, הערוץ והגרסה.",
  // Member import from a file (docs/34 section 4).
  "import.too_many_rows": "אפשר לייבא עד 1,000 שורות בכל פעם. פצלו את הקובץ לכמה קבצים.",
  // Tags and staff notes (docs/34 sections 7 and 8).
  "tag.name_taken": "כבר יש תגית בשם הזה.",
  "tag.name_required": "צריך שם לתגית.",
  "tag.name_too_long": "שם של תגית יכול להיות עד 30 תווים.",
  "tag.color_invalid": "בחרו אחד מששת הצבעים.",
  "tag.limit_reached": "אפשר עד 100 תגיות בעסק.",
  "tag.not_found": "התגית לא נמצאה. ייתכן שמישהו מחק אותה בינתיים.",
  "person.tag_limit_reached": "אפשר עד 20 תגיות ללקוח אחד.",
  "note.body_required": "כתבו את ההערה.",
  "note.too_long": "הערה יכולה להיות עד 1,000 תווים.",
  "note.not_found": "ההערה לא נמצאה. ייתכן שנמחקה בינתיים.",
  "person.not_found": "האדם לא נמצא.",
  // Pictures (docs/33 section 6.3).
  "business.about_too_long": "הטקסט על העסק ארוך מדי. אפשר עד 1500 תווים.",
  "business.years_invalid": "שנות ניסיון: מספר בין 0 ל־80.",
  "business.too_many_price_lines": "אפשר עד 20 שורות מחיר.",
  "business.too_many_trades": "אפשר לבחור עד 5 תחומים.",
  "business.too_many_cities": "אפשר לבחור עד 20 ערים.",
  "business.too_many_pictures": "אפשר עד 12 תמונות. מחקו תמונה כדי להעלות חדשה.",
  "business.pictures_mismatch": "רשימת התמונות השתנתה בינתיים. רעננו ונסו שוב.",
  "picture.caption_too_long": "כיתוב לתמונה הוא עד 120 תווים.",
  "picture.not_found": "התמונה כבר לא קיימת.",
  "price_line.label_required": "לכל שורת מחיר צריך תיאור.",
  "price_line.label_too_long": "תיאור שורת מחיר הוא עד 80 תווים.",
  "price_line.price_invalid": "מחיר הוא מספר שלם בין 0 ל־1,000,000 ₪.",
  "price_line.range_invalid": "המחיר ההתחלתי צריך להיות קטן מהמחיר הסופי.",
  "trade.not_found": "אחד התחומים כבר לא זמין. רעננו ונסו שוב.",
  "city.not_found": "אחת הערים כבר לא זמינה. רעננו ונסו שוב.",
  "media.unavailable": "העלאת תמונות לא זמינה כרגע.",
  "media.too_large": "התמונה גדולה מדי. אפשר עד 8 מגה.",
  "media.empty": "הקובץ ריק. בחרו תמונה אחרת.",
  "media.type": "אפשר להעלות תמונות JPEG, PNG או WebP.",
  "media.not_an_image": "הקובץ הזה לא נראה כמו תמונה.",
  "media.icon_too_small": "הסמל צריך להיות ריבוע של 512 על 512 פיקסלים לפחות.",
  // The studio's brand (docs/35 section 2, WL1).
  "appName.invalid": "שם האפליקציה צריך להיות באורך 1 עד 12 תווים.",
  "accentId.invalid": "בחרו אחד משמונת הצבעים.",
  "iconBackground.invalid": "בחרו רקע בהיר או בצבע המותג.",
};

/** The sentence for a Problem code, when the app has one. */
export function codeMessage(code: string): string | undefined {
  return messages[code];
}

/** A sentence for the person in front of the screen; never the server's English text. */
export function errorMessage(error: unknown, fallback = "משהו השתבש. נסו שוב."): string {
  if (error instanceof TurnstileError) return messages["captcha.failed"]!;
  if (!(error instanceof ProMarketApiError)) return "אין חיבור לשרת. בדקו את החיבור ונסו שוב.";
  if (error.status === 429) {
    const minutes = Math.max(1, Math.ceil((error.retryAfterSeconds ?? 60) / 60));
    return minutes === 1 ? "יותר מדי ניסיונות. נסו שוב בעוד דקה." : `יותר מדי ניסיונות. נסו שוב בעוד ${minutes} דקות.`;
  }
  return messages[error.code] ?? fallback;
}

export function hasCode(error: unknown, ...codes: string[]): boolean {
  return error instanceof ProMarketApiError && codes.includes(error.code);
}

/** A 404 of any kind: the resource's own code (`person.not_found`) or the gateway's plain one. */
export function isNotFound(error: unknown): boolean {
  return error instanceof ProMarketApiError && error.status === 404;
}
