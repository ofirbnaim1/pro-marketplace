# Hebrew copy guide: the business console and the operator screens

> **2026-12-25, task console UX pass.** The console part of the Hebrew guide. The customer app's guide
> (`docs/design/hebrew-copy-guide.md`) is written by another session; when it lands on `main`, its rules win and this
> file keeps only the console-only terms. Benchmark and sources: `benchmark-console-2026-12.md`.

## Voice

Write like a person at an Israeli small-business product (Morning, Wolt for business): short, direct, everyday Hebrew,
plural imperative for instructions to the owner ("שלחו", "בחרו", "נסו שוב"), no gender slashes (never "יקבל/תקבל":
rewrite the sentence so it needs no gender).

| Do | Don't |
|---|---|
| One sentence says what happened and one says what to do. | Three adjectives in a row, or a promise ("חוויה מושלמת"). |
| "לא הצלחנו לשמור. נסו שוב." | "אופס! משהו השתבש." |
| "אין פניות בסינון הזה" and a next step. | A bare "אין נתונים". |
| A verb on every button: "שמירה", "שליחה", "הסתרה" (a noun) or "להשאיר מפורסמת" (a clear action). | "אישור" when the dialog does something else. |
| Numbers as digits, singular as words: "פנייה אחת", "3 פניות". | "1 פניות". Use the count helpers (`waitingText`, `countText`, `reviewCountText`). |

Banned: exclamation marks in product text, "בואו נ...", "בקלות", "מושלם", "חוויה", "אנחנו כאן בשבילכם", "שימו לב",
"ניתן ל..." (write "אפשר"), stacked marketing adjectives, translated English ("עשו זאת", "זהו", "להלן").

## One term for one thing

| Say | Not | Where |
|---|---|---|
| **דף העסק** | עמוד העסק, העמוד, הפרופיל | The console and the operator screens. The customer app still says "עמוד העסק" in 8 places: align it to "דף העסק" (open item for the customer-app session). |
| **לקוחות** | אנשים, מתאמנים, רשומות | The people list and import. The record is "לקוח", never "אדם". |
| **פניות מלקוחות** / **פנייה** | הודעות נכנסות, לידים | The inbox. "פנייה מחכה לתשובה" is the measure of waiting. |
| **ביקורת**, **דיווח**, **בקשת ביקורת** | חוות דעת, תלונה | Reviews. The operator "מחליט": להשאיר מפורסמת / הסתרה. |
| **הצוות**, **חבר צוות** | עובדים, משתמשים | Members, invitations and roles are tabs inside "הצוות". |
| **המנוי שלי**, **מסלול** | חבילה, תוכנית | Billing. |
| **אימות העסק** | אישור עסק, בדיקת עסק | The business side. The operator queue is "אימות עסקים". |
| **צוות ProMarket**, **מפעיל** (code only) | אדמין | In the UI: "צוות ProMarket". |
| **התחברות**, **התנתקות** | כניסה, יציאה | Buttons. "כניסה" only inside a sentence about phone sign-in. |
| **חזרה** | חזור, אחורה | The back arrow on every inner screen; "לכל הפניות" only where it names the list. |

## Patterns

- **Page header:** back arrow (when the page is not a menu section) + eyebrow (the business or the section) + one title +
  one line that says what the page is for. No second title in the body.
- **Empty list:** what is empty, then what to do. "עוד אין פניות. כשלקוח ישלח פנייה מדף העסק, היא תופיע כאן."
- **No results for a search or filter:** "לא נמצאה פנייה שמתאימה" and "נסו חיפוש אחר או נקו אותו."
- **Error:** what failed in "לא הצלחנו ...", then one action. Never a raw key or status code.
- **Destructive action:** the dialog title names the object ("להסתיר את הביקורת?"), the body says what changes and what
  stays, the confirm button repeats the verb ("כן, להסתיר"), the cancel button is "ביטול".
- **Toast:** a past-tense result, no exclamation: "הביקורת הוסתרה".
- **Counts:** on the tabs and filters, as a number after the label ("לא נקראו 3"); the screen-reader label says what is
  counted ("3 פניות מחכות לתשובה").
