# Hebrew copy guide

For everyone who writes screen text, error messages, notifications and the SEO worker's visible text
(`apps/client-web/public/_worker.js`). Code, comments and docs stay in English; only the UI text is Hebrew.
Model: Wolt, Midrag, Israeli bank apps. Short, direct, everyday.

## Unified rules for both apps (2026-12-26, owner: "polish every Hebrew text, correct and not AI-sounding")

These rules win over anything below and over `hebrew-copy-guide-console.md`, which keeps only console terms.

**Language and spelling**

- Standard modern Hebrew, full spelling (כתיב מלא) as the Academy rules it: פנייה, ביקורת, אימות, תוכנית, מספר,
  שיחה, קישור, עדכון, היום, מייד. No colloquial errors ("תעשו", "מה שנקרא", "בכל מקרה" as filler).
- Correct agreement in gender and number everywhere, including with counts ("פנייה אחת", "2 פניות", "עסק אחד").
- Typography: the Hebrew maqaf `־` joins a prefix to digits, Latin or a symbol (ב־WhatsApp, מ־₪49, ל־30 יום);
  gershayim `״` and geresh `׳` in abbreviations (מע״מ, ש״ח, ת״ז, א׳); no ASCII `"` or `'` inside Hebrew words; a
  plain hyphen only in ranges (09:00-17:00) and phone numbers. No em dash `—` inside a sentence: use a period, comma
  or colon. A sentence ends with a period; a button, tab, title, label and toast do not.
- Quotation marks around a name of a screen, button or term are gershayim on both sides: ״הפניות שלי״. Not „…”
  or ASCII quotes.
- Ellipsis only for progress ("שומרים…" with the single `…` character), never for suspense.

**Voice**

- ProMarket is feminine (a company): ״ProMarket לא לוקחת עמלה״, ״ProMarket היא מדריך…״. A business is addressed and
  described in the plural (״השיבו לפנייה״).
- A first-person statement the user signs is worded without gender: ״קראתי את התקנון ואת מדיניות הפרטיות, והם
  מקובלים עליי״, never ״מסכים/ה״.

- Plural imperative for instructions (בחרו, שלחו, נסו שוב); no singular address, no slashes.
- Buttons are verbal nouns (שמירה, שליחה, ביטול, מחיקה), or an infinitive in a confirm dialog ("כן, למחוק").
- Errors: one pattern, "לא הצלחנו ל… . נסו שוב." for a failed action, and a plain fact for a state ("הקישור לא
  תקין"). Never "אופס", "משהו השתבש", "שגיאה!", a status code or a raw key.
- Success toasts: a past-tense fact ("ההגדרות נשמרו"). No "תודה!", no "בהצלחה", no exclamation marks anywhere.
- Banned as AI tells or translationese: "בואו נ…", "חוויה", "מושלם", "בקלות", "במהירות ובקלות", "מזמינים אתכם",
  "שימו לב", "ניתן ל…" (write "אפשר ל…"), "על מנת" (write "כדי"), "במידה ו…" (write "אם"), "להלן", "זהו",
  "עשו זאת", "בצורה + adjective" where an adverb or a verb says it, stacked adjectives, rhetorical questions,
  "פשוט", "מהיום", "כל מה שצריך".

**One term for one thing (both apps)**

| Say | Not |
|---|---|
| דף העסק | עמוד העסק, הפרופיל |
| אימייל, כתובת האימייל | מייל, דוא״ל, דואר אלקטרוני (legal documents may keep "דואר אלקטרוני") |
| התחברות, התנתקות, התחברו | כניסה, יציאה (as action names) |
| פנייה, פניות מלקוחות (console), הפניות שלי (customer) | ליד, בקשה, הודעה נכנסת |
| ביקורת; דירוג only for the stars | חוות דעת, ציון |
| בעל מקצוע / בעלי מקצוע (customer side); העסק (a specific one) | מקצוען, ספק, איש מקצוע |
| לקוח, לקוחות | אדם, אנשים, משתמשים (for customers) |
| התראות | נוטיפיקציות, הודעות מערכת |
| מאומת, אימות העסק | מאושר, מוסמך |
| המנוי שלי, מסלול | חבילה, תוכנית (for a plan) |
| הצוות, חבר צוות | עובדים, משתמשים |
| צוות ProMarket | אדמין, מנהל מערכת |
| קוד אימות | קוד, סיסמה חד־פעמית, OTP |
| חזרה | חזור, אחורה |
| מסך (a place in the app: ״במסך ״החשבון שלי״״) | עמוד (except a printed or legal document) |
| מצב הפנייה | סטטוס |
| התראה בטלפון | פוש, התראת פוש |
| WhatsApp, ב־WhatsApp (Latin, with a maqaf) | וואטסאפ |
| קוד אימות, שליחה חוזרת (resend) | קוד כניסה, OTP |
| לקוח מאומת (a review without a name, also after the account is deleted) | לקוח לשעבר |
| דילוג לתוכן הראשי (skip link) | דלגו לתוכן |
| טוענים… / טוענים את… (screen-reader progress) | טוען את… |
| לא הצלחנו להשלים את הפעולה. נסו שוב. (the generic fallback error in both apps) | משהו השתבש, הפעולה לא הושלמה |
| אפליקציית ניהול העסק (the console, when the customer app mentions it) | הקונסולה, מסוף הניהול |

## Rules

1. **Short and direct.** One idea per sentence. A button is a verb or noun phrase of one to three words.
2. **Address everyone in the plural imperative** ("בחרו", "נסו שוב", "כתבו") and plural possessives ("השם שלכם").
   Do not use singular masculine or feminine ("בחר", "שלחת", "שלך") and never slash forms ("את/ה", "לקוח/ה").
   Where possible, avoid addressing at all: "הפנייה נשלחה".
3. **One word for one thing** (glossary below). Never swap synonyms for variety.
4. **No AI tells**: no "בואו נ...", no stacked adjectives, no em dashes in sentences, no exclamation marks, no
   "חוויה", "מושלם", "בקלות ובמהירות", "מזמינים אתכם", no "ייתכן ש..." when the cause is known.
5. **Errors say what happened and what to do**, without apology or blame. A failed action: "לא הצלחנו לשמור. נסו שוב."; a state: "התוצאות לא נטענו. בדקו שיש חיבור
   לאינטרנט ונסו שוב."
6. **Empty states** say what is missing and give one action: "אין עדיין ביקורות".
7. **Success** is a plain fact: "הביקורת פורסמה", "ההעדפות נשמרו". No "תודה!".
8. **Numbers**: use the singular form for one ("ביקורת אחת", "בעל מקצוע אחד"), digits for more. Prices as
   `₪250` or "החל מ־₪250"; always say whether VAT is included ("המחירים כוללים מע״מ").
9. **Foreign words**: write the Hebrew term (פנייה, ביקורת). Brand names stay Latin inside `<bdi>`.
10. **Names of businesses and user text** are always rendered in `<bdi>` so direction does not break.

## Glossary

| Concept | Use | Do not use | Note |
|---|---|---|---|
| The business on its page, in a chat, in an error | העסק | המקצוען, הספק, הנותן שירות | "שליחת פנייה לעסק" is shortened to "שליחת פנייה" where the page is clear |
| The person or company you search for | בעל מקצוע / בעלי מקצוע | איש מקצוע, מקצוען, ספק | Used in search, results count, home. "בעל מקצוע" is the generic masculine, as on Midrag and pro.co.il |
| A message that starts a conversation | פנייה (הפניות שלי) | בקשה, ליד, הצעה, ליד | Verb: "שליחת פנייה" |
| A customer's review | ביקורת / ביקורות | חוות דעת, דירוג (as a noun for the text) | "דירוג" only for the stars and the score |
| The star score | דירוג | ציון | "דירוג 4 ומעלה בלבד" |
| Business confirmed by us | מאומת | מאושר, מוסמך | Tag next to the name; in the SEO text "עסק מאומת" |
| Typical time to first answer | "משיבים תוך כ־15 דקות" | "עונה בדרך כלל תוך" | Plural (the business is a team) |
| Starting price | "החל מ־₪250" | "מחיר פתיחה", "מ-" | |
| Customer who wrote a review | לקוח מאומת | לקוח/ה, לקוח לשעבר | |
| Your conversations list | הפניות שלי | השיחות שלי, ההודעות שלי | Tab and page title |
| Alerts from us | התראות | הודעות מערכת, נוטיפיקציות | "הודעות" are the chat messages |
| Search | חיפוש | איתור | Button: "חיפוש" |
| Order of results | מיון (control), "מומלצים" (default) | "סדר לפי", "הכי טוב" | Options: מומלצים, דירוג גבוה, הכי הרבה ביקורות, מענה מהיר |
| Switch of layout | כרטיסיות / רשימה | גריד, תצוגת כרטיסים | Group label "תצוגה" |
| Go back | חזרה | אחורה, חזור | Accessible label of the arrow |
| Try again | נסו שוב | לחצו כאן לניסיון חוזר | |
| Not signed in | התחברות (button and header link), "התחברו" | כניסה, כניסה למערכת | |

## Before and after

| Before | After | Why |
|---|---|---|
| לא הצלחנו לטעון את התוצאות | התוצאות לא נטענו | Plain fact, no "we" |
| ייתכן שהקישור שגוי או שהעמוד של העסק לא פעיל כרגע | הקישור לא תקין, או שהעמוד של העסק לא פעיל כרגע | No hedging |
| עונה בדרך כלל תוך 15 דקות | משיבים תוך כ־15 דקות | Plural, shorter |
| עוד לא שלחת פניות | עוד לא נשלחו פניות | No singular address |
| איך קוראים לך? | השם שלכם | Neutral |
| תודה! הביקורת פורסמה | הביקורת פורסמה | No exclamation |
| לקוח/ה לשעבר | לקוח מאומת | No slash |
| מוצאים בעל מקצוע מדורג, בלי עמלות | בעל מקצוע לבית, עם ביקורות אמיתיות | Says the value, not the mechanics |
| הצגת עוד בעלי מקצוע | עוד בעלי מקצוע | Shorter |
| לא מצאנו בעלי מקצוע שמתאימים לחיפוש | אין תוצאות לחיפוש הזה | Direct |
