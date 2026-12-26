import { useEffect } from "react";
import { BackButton } from "../../shared/BackButton";
import { ButtonLink } from "../../shared/design-system";

/** The day this statement was last checked against the screens; change it with the text. */
export const STATEMENT_UPDATED = "25 בדצמבר 2026";

/**
 * The accessibility statement (הצהרת נגישות) the Equal Rights for Persons with Disabilities regulations (service
 * accessibility, 2013, regulation 35) ask of a website, against Israeli standard IS 5568 (WCAG 2.1 AA). Public, linked
 * from the footer of every page of both apps (task A11Y-1). The coordinator's details are placeholders until the owner
 * names one; the same text is in apps/admin-web.
 */
export function AccessibilityStatementPage() {
  useEffect(() => {
    document.title = "הצהרת נגישות | ProMarket";
  }, []);
  return (
    <main className="tp-page tp-stack tp-statement">
      <div>
        <BackButton fallback="/" />
      </div>
      <h1>הצהרת נגישות</h1>
      <p>
        <bdi>ProMarket</bdi> מחברת בין לקוחות לבעלי מקצוע ורואה חשיבות רבה בכך שכל אחד ואחת, כולל אנשים עם מוגבלות,
        יוכלו להשתמש בשירות בעצמאות, בשוויון ובכבוד. ההצהרה חלה על אתר הלקוחות ועל ממשק בעלי המקצוע והצוות.
      </p>

      <h2>רמת הנגישות</h2>
      <p>
        האתר הותאם לדרישות תקנות שוויון זכויות לאנשים עם מוגבלות (התאמות נגישות לשירות), התשע״ג-2013, ולתקן הישראלי ת״י
        5568, המבוסס על הנחיות <bdi>WCAG 2.1</bdi> ברמה <bdi>AA</bdi>.
      </p>

      <h2>מה עשינו כדי להנגיש את האתר</h2>
      <ul>
        <li>האתר כתוב בעברית מימין לשמאל, עם שפה וכיוון מוגדרים לקוראי מסך.</li>
        <li>כל הפעולות זמינות במקלדת בלבד, עם סימון פוקוס ברור, וקישור „דלג לתוכן הראשי” בתחילת כל עמוד.</li>
        <li>לכל שדה בטופס יש תווית, והודעות שגיאה מוקראות על ידי קורא המסך ליד השדה שבו הן מופיעות.</li>
        <li>ניגודיות הצבעים עומדת ביחס של 4.5:1 לפחות לטקסט, ומצב לעולם אינו מוצג בצבע בלבד.</li>
        <li>לתמונות של עסקים יש טקסט חלופי; תמונות מעוצבות בלבד מוסתרות מקוראי מסך.</li>
        <li>
          האתר עובד בטלפון ובמחשב עם אותן פעולות, תומך בהגדלת תצוגה עד 200% ויותר בלי גלילה הצידה, ואזורי לחיצה הם בגודל
          44 פיקסלים לפחות.
        </li>
        <li>מי שביקש בהגדרות המכשיר להפחית תנועה לא יראה אנימציות.</li>
        <li>
          האתר נבדק בכלים אוטומטיים (<bdi>axe</bdi>), בניווט במקלדת ובקורא מסך, בדפדפנים הנפוצים בטלפון ובמחשב.
        </li>
      </ul>

      <h2>מה עדיין לא נגיש</h2>
      <p>
        אנחנו ממשיכים לבדוק ולשפר. תמונות שבעלי מקצוע מעלים לדף העסק מקבלות טקסט חלופי לפי שם העסק, ובעל העסק יכול לתאר
        אותן במדויק יותר. אם מצאתם רכיב שאינו נגיש, נשמח שתספרו לנו.
      </p>

      <h2>פנייה לרכז הנגישות</h2>
      <p>נתקלתם בקושי? פנו לרכז הנגישות ונחזור אליכם בהקדם.</p>
      <ul>
        <li>שם רכז הנגישות: [שם רכז הנגישות]</li>
        <li>
          טלפון: <bdi>[מספר טלפון]</bdi>
        </li>
        <li>
          דואר אלקטרוני: <bdi>[כתובת דואר אלקטרוני]</bdi>
        </li>
        <li>כתובת למשלוח דואר: [כתובת]</li>
      </ul>
      <p>כדי שנוכל לעזור, ציינו בפנייה את הדף שבו נתקלתם בקושי, מה ניסיתם לעשות, ובאיזה דפדפן ומכשיר השתמשתם.</p>

      <p className="tp-muted">ההצהרה עודכנה לאחרונה ב־{STATEMENT_UPDATED}.</p>
      <div>
        <ButtonLink to="/" variant="secondary">
          חזרה לדף הבית
        </ButtonLink>
      </div>
    </main>
  );
}
