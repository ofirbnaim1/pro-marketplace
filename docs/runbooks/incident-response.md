# Incident response runbook

Task SEC-3, 2026-12-25. For the owner and anyone the owner names as on call. Read it once now, not during an incident.

> **Draft for lawyer review.** The duty to report a severe security incident to the Privacy Protection Authority
> (הרשות להגנת הפרטיות) comes from the Privacy Protection Regulations (Data Security), 5777-2017, and amendment 13. The
> text below says what to do; the exact legal test, deadline and form must be confirmed by an Israeli lawyer before the first
> real customer (open point in `docs/legal/README.md`). **When in doubt, treat it as notifiable and call the lawyer
> the same day.** The Hebrew templates in section 9 are drafts for the lawyer's review as well.

Related: `docs/security/security-procedures.md` (who may access what), `docs/runbooks/backup-restore.md`,
`SECURITY.md` (how weaknesses are reported to us).

## 1. What counts as an incident

A **security incident** is anything that may have exposed, changed, destroyed or blocked access to personal data, or let
someone act as someone they are not. Examples:

- one business could read another business's data, or a customer's phone number reached someone it should not;
- a secret, token or connection string was pasted, committed or logged (even briefly);
- an operator or owner account, an AWS, Neon, Cloudflare, GitHub or registrar login was taken over, or a laptop or phone
  with an authenticator app was lost or stolen;
- unexpected operator activity in the access log (`/operator/access-log`), or a sign-in alert from Cognito;
- a database or media restore was needed because of damage, or the site was taken down on purpose by someone else;
- a vendor tells us about their own incident.

A **severe incident** (אירוע אבטחה חמור) is one that involves, or may involve, **a large part of the database's personal
data, or data that is sensitive, or the loss of control of the data**. Examples: the whole directory of phones
exposed, the production database or a backup copied by someone else, ransomware, a stolen operator session used to export
data. Any doubt: treat it as severe and decide later.

## 2. Detection: where we look

| Signal | Where | Who sees it |
|---|---|---|
| Operator activity | `/operator/access-log` (refused calls, `mfa_required`, off-hours use, one operator on many businesses) | Owner, monthly and after any alert |
| Cognito sign-in anomalies | AWS console, operator and customer pools | Owner |
| Errors, throttling, Neon usage, cost | CloudWatch alarms and AWS Budgets email (docs/01) | Owner (alarm email) |
| Secret scanning, dependency alerts | GitHub (Dependabot, secret scanning if enabled) | Owner |
| A user's or researcher's report | The owner directly (`SECURITY.md`) | Owner |
| Vendor notice | Email from AWS, Neon, Cloudflare, Meta | Owner |

Alarm emails must reach a mailbox the owner reads daily; check this at each annual review.

## 3. First hour: contain

Do these in order, and write each action with its time in the incident log (section 5) as you go. Do not delete
anything: evidence first.

1. **Stop the bleeding, smallest change that works.**
   - Account takeover or lost device: disable the operator (`UPDATE platform_admin.operators SET status = 'disabled'` with
     the migrator role; the console refuses them at once), reset the password in Cognito, sign them out
     (Cognito: global sign-out), remove the authenticator row if the phone is lost.
   - Leaked secret: **rotate it** (new value in SSM Parameter Store, written by a person; for the database role passwords,
     the DB role password and the SSM value together), then redeploy so functions pick it up. Revoke the old one at its source (AWS key, Neon
     role, Cloudflare token, GitHub token). The migrator or root credentials: also check the account's CloudTrail for use.
   - Cross-tenant read or a code bug: take the route out (revert or a one-line guard on the route, hotfix PR), or put the
     affected business in a suspended state from the operator console (this needs a step-up code).
   - Whole-service attack: Cloudflare "Under Attack" mode and the rate limits (OPS-1); in the worst case take the API
     function's alias out of service in the AWS console.
2. **Preserve evidence.** Do not delete log groups, branches or objects. Copy the relevant CloudWatch Logs Insights
   results (counts and ids, no message bodies) and the relevant operator access log rows into the incident log. A Neon
   branch from a point just before the event is a read-only copy of the evidence (and costs compute only when used;
   delete it only after the owner decides, per the CLAUDE.md rule on branch deletes).
3. **Tell the owner if you are not the owner**, by phone. Owner decides severity (section 4).

## 4. Assess

Fill in, in the incident log:

- What happened, when it started, when it was found, when it was contained.
- Which data: which tables and fields, and which actors (customers, professionals, operators). Use ids and counts, never the data.
- How many people (a count or a range) and whether any data is sensitive in the regulations' sense (free-text messages can be).
- Was the data readable by the attacker (encrypted fields such as registration numbers stay unreadable without the key: ADR-0026)?
- Is it still going on? Could it happen again the same way?
- Severity: **low** (no personal data left the system, no one else could act as a user), **moderate** (limited exposure to
  an identified small set, now contained), **severe** (section 1).

## 5. The incident log

A private document outside the repository (it will contain personal details). One per incident. Fields: id, discoverer,
dates and times, timeline of actions, data and people involved (counts), decision on notification and who decided,
copies of what was sent, root cause, fixes, follow-ups. The repository gets only the **lessons**, written without personal
data, as a short note under `docs/security/` when the incident is closed.

## 6. Notify

### 6.1 The Privacy Protection Authority (severe incidents)

1. Decide with the lawyer, the same day if possible. The default is to notify.
2. Notify **without delay** (the regulations say "immediately"; do not wait for the full investigation), through the
   Authority's channel for reporting severe security incidents. Find the current form and address on the Authority's
   website (gov.il, Privacy Protection Authority) and write the link here once checked: `[LINK TO CONFIRM]`.
3. The notice says: what happened, which database and which kinds of data, how many people (estimate), what we already
   did to contain it, what we will do next, a contact person. Keep it factual. Do not guess a cause.
4. Within a short time after, send the Authority the investigation summary and the steps taken (the lawyer sets the
   timing; the regulations also require the owner to examine the need to notify the people affected after the Authority is told, and the
   Authority can order it).
5. Record the report's date, time and reference in the incident log.

### 6.2 The people affected

Notify people when their data was exposed in a way that could harm them (identity, phone, messages), when the Authority
orders it, or when the lawyer advises it. Send as fast as the facts allow; our own target is 72 hours from the decision (a project target, not a legal deadline; the lawyer sets the real one). Use the channel we already use for them
(email, or WhatsApp where they agreed, or in the app). Use the Hebrew templates in section 9; fill the placeholders from
the incident log; do not include more detail about the attack than people need.

### 6.3 Others

- Vendors involved (AWS, Neon, Cloudflare, Meta, the payment provider): open a support case with the incident id.
- The payment provider, if card or payment data may be involved.
- The police only if the lawyer advises (extortion, theft).
- Insurance, if the company has a cyber policy (none today).

## 7. Eradicate and recover

- Fix the root cause in a PR with a test that fails before the fix (CONTRIBUTING.md). Hotfixes still need the five CI
  jobs green once billing for Actions is restored; until then run the checks locally and say so in the PR.
- Rotate every secret the attacker could have seen, even if there is no proof it was used.
- If data was changed or deleted: restore using `docs/runbooks/backup-restore.md`. Prefer restoring into a **new branch** and copying
  back only the damaged rows; do not overwrite production in one step.
- Re-enable what was disabled (operators, routes, businesses) one at a time, and watch the access log and the alarms.
- Force every operator to re-enrol in MFA if the operator pool or the encryption key may have been exposed (delete their
  `platform_admin.operator_mfa` rows; rotate the data key version as in ADR-0026).

## 8. Operator access reset (lost phone and recovery codes)

For the owner, with the migrator role, after verifying the person by another channel (a call, not email):

```sql
-- removes the authenticator app, the recovery codes and the verified sign-ins of one operator
DELETE FROM platform_admin.operator_mfa WHERE operator_id = '<operator uuid>';
DELETE FROM platform_admin.operator_recovery_codes WHERE operator_id = '<operator uuid>';
DELETE FROM platform_admin.operator_mfa_sessions WHERE operator_id = '<operator uuid>';
```

The person signs in and sets up the app again from the first screen. Write the reset in the owner's log of operator changes.

## 9. Hebrew notice templates (drafts for lawyer review)

Placeholders are in square brackets. Keep the tone calm and short. No attack technique, no blame.

### 9.1 To affected customers

> נושא: עדכון חשוב לגבי אבטחת המידע שלך ב-ProMarket
>
> שלום [שם],
>
> אנחנו כותבים כדי לעדכן אותך באירוע אבטחה שגילינו ב-[תאריך הגילוי].
>
> **מה קרה:** [תיאור קצר ועובדתי, למשל: "גורם לא מורשה הצליח לצפות בשמות ובמספרי טלפון של לקוחות שפנו לבעלי מקצוע בין [תאריך] ל-[תאריך]"].
>
> **איזה מידע נחשף:** [רשימה: למשל שם, מספר טלפון]. **לא** נחשפו: [למשל פרטי כרטיס אשראי, סיסמאות].
>
> **מה עשינו:** עצרנו את הגישה ב-[תאריך ושעה], תיקנו את הליקוי, ודיווחנו לרשות להגנת הפרטיות.
>
> **מה כדאי לך לעשות:** [למשל: היזהרו מהודעות או שיחות לא צפויות שמבקשות פרטים או כסף, ואל תמסרו קודי אימות לאף אחד. ProMarket לא תבקש ממך קוד אימות בשיחה].
>
> לשאלות ולבקשות עיון במידע שלך אפשר לפנות אלינו: [כתובת מייל לפניות פרטיות], [טלפון, אם יש].
>
> אנחנו מצטערים על אי הנוחות ופועלים כדי שזה לא יקרה שוב.
>
> צוות ProMarket

### 9.2 To affected professionals (businesses)

> נושא: עדכון חשוב לגבי אבטחת המידע של [שם העסק] ב-ProMarket
>
> שלום [שם],
>
> ב-[תאריך הגילוי] גילינו אירוע אבטחה שעשוי להשפיע על המידע של [שם העסק] ושל הלקוחות שפנו אליכם דרך ProMarket.
>
> **מה קרה:** [תיאור קצר ועובדתי].
>
> **איזה מידע נחשף:** [רשימה, למשל פרטי העסק, פניות של לקוחות, מספרי טלפון]. **לא** נחשפו: [למשל מספרי רישום ורישיון, שהם מוצפנים ולא היו קריאים].
>
> **מה עשינו:** [עצרנו את הגישה, תיקנו, דיווחנו לרשות להגנת הפרטיות].
>
> **מה אנחנו מבקשים מכם:** [למשל: להחליף סיסמה, להפעיל אימות דו־שלבי, ולהיזהר מפניות חשודות בשם ProMarket]. אם הלקוחות שלכם צריכים לקבל הודעה, נשלח אותה בשמנו, ונתאם אתכם לפני.
>
> לפרטים נוספים: [כתובת מייל], [טלפון].
>
> צוות ProMarket

### 9.3 Short in-app or site banner

> אנחנו מטפלים באירוע אבטחה. השירות [פועל כרגיל / פועל באופן מוגבל]. עדכון נוסף: [זמן]. פרטים: [קישור].

### 9.4 First message to the Authority (outline, to adapt to the Authority's form)

> שם המאגר: ProMarket. בעל המאגר: [שם החברה, מספר]. איש קשר: [שם, טלפון, מייל].
> מועד האירוע: [..]. מועד הגילוי: [..]. מצב האירוע: [נמשך / נעצר ב-..].
> תיאור האירוע: [..]. סוגי המידע: [..]. מספר נושאי מידע משוער: [..]. האם נחשף מידע רגיש: [..].
> פעולות שננקטו לבלימה: [..]. פעולות מתוכננות: [..]. האם נשלחה הודעה לנושאי המידע: [כן/לא/מתוכנן ב-..].

### 9.5 When no notice is needed

Write in the incident log: why the exposure was not of personal data or could not harm people, who decided, and the date.

## 10. After the incident

Within 14 days: a blameless review (what we saw, what we did, what slowed us down), fixes added to the board with owners,
the lessons note in `docs/security/`, an update to this runbook, and an entry in the review table of
`docs/security/security-procedures.md`.

## 11. Practice

Once a year (with the restore drill) run a tabletop: pick one example from section 1, walk through sections 3 to 6 with the
actual accounts open, and fix what does not work (a missing phone number, an expired access, a mailbox that nobody reads).
