# Hebrew copy guide (customer app)

For everyone who writes screen text, error messages, notifications and the SEO worker's visible text
(`apps/client-web/public/_worker.js`). Code, comments and docs stay in English; only the UI text is Hebrew.
Model: Wolt, Midrag, Israeli bank apps. Short, direct, everyday.

## Rules

1. **Short and direct.** One idea per sentence. A button is a verb or noun phrase of one to three words.
2. **Address everyone in the plural imperative** ("בחרו", "נסו שוב", "כתבו") and plural possessives ("השם שלכם").
   Do not use singular masculine or feminine ("בחר", "שלחת", "שלך") and never slash forms ("את/ה", "לקוח/ה").
   Where possible, avoid addressing at all: "הפנייה נשלחה".
3. **One word for one thing** (glossary below). Never swap synonyms for variety.
4. **No AI tells**: no "בואו נ...", no stacked adjectives, no em dashes in sentences, no exclamation marks, no
   "חוויה", "מושלם", "בקלות ובמהירות", "מזמינים אתכם", no "ייתכן ש..." when the cause is known.
5. **Errors say what happened and what to do**, without apology or blame: "התוצאות לא נטענו. בדקו שיש חיבור
   לאינטרנט ונסו שוב." Not "לא הצלחנו לטעון...".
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
| Not signed in | התחברות (button), "התחברו" | כניסה למערכת | The header link "כניסה" stays |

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
