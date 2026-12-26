# Console benchmark, December 2026

How strong business dashboards handle the jobs our console handles (inbox, reviews, settings, operator queue), with
concrete patterns to copy and an honest list of where we fall short.

**Method and limits.** Research on 2026-12-25 with web search and page fetches. Several sources blocked or returned
thin pages: Thumbtack's help centre returned an empty page; two Angi help articles returned 404; the Wolt Hebrew
subscription page was only a loading shell; Morning and iCount marketing pages carry few app labels. Where a fact comes
from a third party (a vendor blog, a forum) it says so. Anything marked **unverified** is from memory and was not seen in
a source. No screenshots of the logged-in apps were available, so layout claims come from help text, not from the UI.

**Our state, read from code (2026-12-25).**
- Console shell: side menu on 1024px and up; under that an app bar, a drawer, a 4-item bottom bar plus "עוד", a command
  palette (Ctrl K), an unread badge on "פניות מלקוחות" (`ConsoleLayout.tsx`). No page header component with a back arrow;
  each page builds its own header (eyebrow + h1).
- Inbox list: four filter segments, no search, no counts on the segments, no quick actions, empty state per filter
  (`InquiriesPage.tsx`). The conversation page has a back icon button (`InquiryPage.tsx`).
- Reviews: one rating card, a list, "load more", report dialog; no filter by reply state, no unreplied count
  (`ReviewsPage.tsx`).
- Settings: an in-page index of sections (anchors) on desktop, single column on a phone, a per-card save button that is
  disabled until something changes, a success toast (`SettingsPage.tsx`).
- Operator: a plain top row of three links, no counts, no back, no search; the queue is a stack of cards on every
  width; decisions in a dialog with a mandatory reason; no keyboard shortcuts (`OperatorLayout.tsx`,
  `OperatorVerificationsPage.tsx`).
- Design system promises a `tp-table--stack` (table on desktop, cards under 600px), bottom-sheet dialogs, a command
  palette and toasts (docs/25 section 7 and 9); the operator screens do not use the table.

## Top 10 findings, ordered by impact

1. **Show the number that needs action on every entry point, not only inbox unread.** Zendesk and Intercom show view
   lists with counts; Angi's lead list keeps status per lead. Ours: counts only on the inbox menu item; the operator
   tabs, the reviews item (unreplied) and verification (pending) show none.
2. **Make the inbox a working queue: search, status counts on the filters, a "needs reply" default.** Shopify
   orders list: search plus filters plus saved filters; Intercom: filter, keyword search, saved views.
3. **One page-header pattern with a back arrow and a fixed title position.** Calendly's mobile flow ("See all" opens a
   full list, back returns); Wolt's merchant sidebar. We have back only on the conversation page.
4. **Operator landing page = queue summary with counts, then the table.** Zendesk/Intercom views; we land on a card
   stack with no totals.
5. **Operator list as a table on desktop, cards on a phone, with row preview and keyboard.** Intercom: table layout,
   row opens a right-side preview, `L` toggles layout, `J/K` move, Ctrl K opens actions. We already own `tp-table--stack`
   and a command palette; we do not use them in the operator area.
6. **Quick replies / saved replies and an auto-reply.** Angi has three template responses plus "Write your own";
   Thumbtack community describes saved replies. Ours: "נוסחי ההודעות" exist as notification wording, not as
   reply snippets in the chat composer (to be confirmed in `InquiryPage.tsx`; the composer was only partly read).
7. **Response-time nudge tied to ranking, shown in the console.** Thumbtack pros report a response-rate metric tied to
   status (community posts, anecdotal); Angi says call within 15 minutes. Ours: one muted sentence under the inbox
   title.
8. **Settings: sticky or dirty-state save and per-section anchors on a phone too.** Our desktop index works; on a phone
   there is no index and each card has its own save. Calendly and Shopify keep the page-level actions in view
   (Shopify: unverified, from memory).
9. **Destructive actions: confirm with the consequence in words, offer undo where it is cheap.** Our operator dialog
   already requires a reason; the inquiry status change and tag/people deletes should be checked for the same.
   Calendly puts delete behind a three-dot menu and in a bulk bar.
10. **Hebrew business wording: use the words Israeli finance SaaS already trained users on** (see section 8):
    "הגדרות העסק", "הגדרות החשבון", "הרשאות", "שמירה לטיוטה", "ביטול מסמך", "מחירון", "המינוי שלי". We already use
    "הגדרות העסק" and "המנוי שלי".

## 1. Page header and back navigation

| Pattern | Who does it | Our gap | Proposed fix |
|---|---|---|---|
| Detail page has a back affordance and the list keeps its scroll and filter | Calendly mobile: Home shows five event types, "See all" opens the full searchable list ([Calendly help](https://calendly.com/help/how-to-organize-and-manage-your-event-types)) | Only `InquiryPage` has a back button; reviews, verification, settings, people detail have none. Filter state in `InquiriesPage` is local `useState`, so back resets it | One `PageHeader` (eyebrow, h1, optional back, optional actions); keep list filter in the URL query |
| Sidebar as the home of navigation, status toggle in the header | Wolt Merchant App: sidebar with Active Orders, Past Orders, Menu Editor, Settings; venue "Open" toggle ([Wolt](https://merchant.wolt.com/en/est/learning-center/use-wolt-merchant-app)) | Our "available / not available" state for the business is not in the header | Evaluate a header toggle "קבלת פניות" (accepting enquiries); it needs a product decision (unverified need) |
| Breadcrumb in help/settings areas | Morning help centre uses breadcrumb "הגדרות החשבון" ([Morning permissions page](https://www.greeninvoice.co.il/help-center/permissions-actions/)) | None on the console | Not needed on a phone; add on desktop settings only |

## 2. Mobile navigation

| Pattern | Who does it | Our gap | Proposed fix |
|---|---|---|---|
| Few primary destinations, rest in a menu | Wolt Merchant App sidebar of six entries ([Wolt](https://merchant.wolt.com/en/est/learning-center/use-wolt-merchant-app)); Angi "Leads" tab ([Angi](https://intercom.help/angi/en/articles/5088050-how-to-respond-to-a-lead-or-claimed-deal)) | 4 tabs + "עוד" with 12 menu entries; order is fixed, not by what has work waiting | Keep 4 tabs; sort the fifth ("עוד") sheet by items with counts first |
| Keyboard/palette entry on desktop | Intercom Ctrl K with a shortcut cheat sheet ([Intercom Inbox](https://www.intercom.com/help/en/articles/6258745-the-inbox-explained), [Command K](https://www.intercom.com/help/en/articles/6272267-how-to-use-command-k-in-the-inbox)) | We have Ctrl K; no cheat sheet, no `?` | Add a "קיצורי מקלדת" row to the palette |
| Sound/notification control for incoming work | Wolt lets the merchant pick a notification sound and warns to keep the app open ([Wolt](https://merchant.wolt.com/en/est/learning-center/use-wolt-merchant-app)) | Notification settings exist, no test notification | "שליחת התראת בדיקה" button in notification settings (idea) |

## 3. Inbox and list views: filters, search, counts, quick actions

| Pattern | Who does it | Our gap | Proposed fix |
|---|---|---|---|
| Search plus filters plus saved filter combinations | Shopify orders: search by number, name, email, product; filters by status, date, channel; saved filters ([Shopify help](https://help.shopify.com/manual/orders/search-view-print-orders), [filtering](https://help.shopify.com/en/manual/fulfillment/managing-orders/viewing-orders/filtering-orders)) | No search on inbox, reviews, people lists | Add a search input (name, phone, trade) to the inbox; defer saved views |
| Views with real-time membership; table vs chat layout; selected row previews on the right | Intercom Inbox Views, table layout, `L` toggles ([Intercom](https://www.intercom.com/help/en/articles/6258745-the-inbox-explained)) | Inbox is one layout | On desktop show list + conversation side by side (we already have `styles.split` inside the conversation) |
| Counts per view | Zendesk Views list shows a ticket count per view, counts refresh periodically (third party: [eesel guide](https://www.eesel.ai/blog/zendesk-ticket-views-for-agents-setup)); Zendesk's own page: [agent interface](https://support.zendesk.com/hc/en-us/articles/4408883355546-Introduction-to-the-Support-agent-interface-standard-agent-interface) | Segments "הכול / לא נקראו / חדשות / פתוחות" have no numbers | Show the count inside each segment label, e.g. "חדשות 3" |
| Status stored per lead and updated at each touch | Angi: Contact & Qualify, Initial, Selling, In Progress, Closed - Won, Closed - Did Not Win; older labels New, Contacted, Scheduled, Closed Won, Closed Lost ([search summary of Angi help](https://intercom.help/angi/en/articles/5088050-how-to-respond-to-a-lead-or-claimed-deal)) | We have statuses and a status select inside the conversation only | Allow the status change from the list row (swipe or row menu) |
| Auto-reply templates | Angi: three prewritten templates, "Change your template", "Write your own" ([Angi help via search result](https://intercom.help/angi/en/articles/9505082-set-up-automated-responses-in-the-angi-leads-pro-app), page itself returned 404 when fetched) | No auto-first-reply | Offer an optional "תשובה ראשונית אוטומטית" per trade |
| Bulk actions via checkboxes and a bottom toolbar | Calendly event types: tick cards, toolbar at the bottom with delete and toggle ([Calendly](https://calendly.com/help/how-to-organize-and-manage-your-event-types)); Intercom "select all matching" on search results | None; operator queue has none | Operator only: multi-select on the review reports to dismiss in bulk |
| Response-time metric | Thumbtack community posts about a response-time percentage that affects pro status (anecdotal: [community](https://community.thumbtack.com/discussion/1898/response-time-front-desk)); Angi recommends calling within 15 minutes ([Angi](https://intercom.help/angi/en/articles/6213728-why-it-s-important-to-call-quickly)) | A single sentence under the title | Show "זמן תגובה ממוצע" on the dashboard and in the header chip of the inbox |
| Yelp for Business: reply to reviews and customer messages from the same app | [Yelp for Business Owners app listing](https://apps.apple.com/app/id936983378) | Reviews and inbox are separate screens | Fine; link them from a dashboard "needs your attention" card |

## 4. Onboarding checklist and empty states

| Pattern | Who does it | Our gap | Proposed fix |
|---|---|---|---|
| Setup checklist with the next step highlighted | Booksy: early setup is a series (mobile payments, deposits, padding time, services) ([Booksy checklist blog](https://biz.booksy.com/en-gb/blog/your-back-to-business-101-checklist)); Calendly onboarding has a "Get started" checklist, seen only in a third-party capture ([saasframe](https://www.saasframe.io/examples/calendly-get-started-checklist)) | Dashboard "לוח הבקרה" is a placeholder per the code comment | A 5-step card: business details, trades and areas, photos, submit verification, share your page |
| Personal help in onboarding | Booksy offers 1:1 onboarding and free data transfer ([Booksy](https://biz.booksy.com/make-the-switch)) | Help page exists | Link "עזרה ויצירת קשר" from the checklist |
| Empty state says what comes next and how to fill it | Our own `EmptyState` already does this: "עוד אין פניות ... תקבלו התראה" | OK in inbox and reviews; operator uses a bare `<p class="tp-muted">` | Use `EmptyState` in operator lists too |
| Verification as a gate on a feature | Google: replying to reviews needs a verified profile, and the Reply button is missing otherwise ([Google](https://support.google.com/business/answer/3474050?hl=en)) | We show verification as a menu item | Show a banner on the reviews page: "הביקורות מתפרסמות אחרי אימות" when unverified |

## 5. Settings layout

| Pattern | Who does it | Our gap | Proposed fix |
|---|---|---|---|
| Settings grouped by object, not by technical area | Morning help centre category "הגדרות החשבון" covers account, business and documents ([Morning help](https://www.greeninvoice.co.il/help-center/)) | One long page of eight cards | Group in three tabs: "העסק", "התראות והודעות", "המנוי והנתונים" |
| Settings under a profile-level page, separate from business functions | Wolt consumer settings: "פרופיל", "פרטים אישיים", "אמצעי תשלום" ([Wolt settings](https://wolt.com/he/me/settings)) | "אבטחת החשבון" and "הגדרות" are separate, fine | Keep |
| Role permissions named in words | Morning: "הרשאת מייצג", "הרשאת תפעול שוטף", "הרשאת שותפים" ([Morning](https://www.greeninvoice.co.il/help-center/permissions-actions/)); Google lists "Respond to reviews of the business" per role ([Google](https://support.google.com/business/answer/9075681)) | "תפקידים" page exists | Show a one-line plain description per role |
| Time zone as a full select | None seen | Single-option select "Asia/Jerusalem" with English text | Remove the control while only Israel is supported |

## 6. Destructive confirmation and toasts

| Pattern | Who does it | Our gap | Proposed fix |
|---|---|---|---|
| Rejection reason from a short list plus "Other" | Wolt: "Missing items", "Too busy", "Closing soon", "Other", then "Continue" ([Wolt](https://merchant.wolt.com/en/est/learning-center/use-wolt-merchant-app)) | Operator reject needs a free-text reason of 5 to 500 chars | Add 4 reason chips that fill the text, keep free text |
| Cancel is a guided flow, not one click | Morning cancel-document button "להתחיל את תהליך הביטול", then "הפקת מסמך" ([Morning](https://www.greeninvoice.co.il/help-center/tax-invoice-receipt-cancel/)) | Suspend is a ghost-danger button next to approve in the same row | Move "השעיה" to a menu inside the dialog with its own confirm text |
| Delete lives in an overflow menu, not beside primary actions | Calendly card three-dot menu ([Calendly](https://calendly.com/help/how-to-organize-and-manage-your-event-types)) | Mixed | Audit delete buttons; use `ghost-danger` only inside a confirm dialog |
| Toast after save | We toast "ההגדרות נשמרו" and "{name}: {status}" | Toast text for decisions is terse | "העסק אושר ופורסם" instead of a raw status word |
| Pending moderation after submit | Google replies are checked before posting, usually within 10 minutes ([Google](https://support.google.com/business/answer/3474050?hl=en)) | Reply flow shows no pending state (to be confirmed) | Show "התגובה נבדקת" if replies get moderation |

## 7. Operator back office

| Pattern | Who does it | Our gap | Proposed fix |
|---|---|---|---|
| Landing = the queues with counts | Zendesk views list with counts, folders by `::` in the view title ([Zendesk interface](https://support.zendesk.com/hc/en-us/articles/4408883355546-Introduction-to-the-Support-agent-interface-standard-agent-interface), [eesel guide](https://www.eesel.ai/blog/zendesk-ticket-views-for-agents-setup)) | `/operator` opens a card list for one queue | Landing page with three tiles: pending verifications, open review reports, subscriptions needing action |
| Table on desktop with sortable columns, saved per user | Intercom table layout ([Intercom](https://www.intercom.com/help/en/articles/6258745-the-inbox-explained)) | Cards everywhere | Use `tp-table--stack` with columns: business, trades, submitted, waiting time, flags |
| Keyboard: next/previous item, assign, palette | Intercom: `J` and `K` move, `A` assign, `L` layout, Ctrl K ([Intercom shortcuts, third-party mirror](https://intercom.help/waalaxy/en/articles/10032873-what-are-the-keyboard-shortcuts-of-the-inbox)); Zendesk: Ctrl+Alt+Q accept, Ctrl+Shift+1-9 switch tab ([Zendesk announcement](https://support.zendesk.com/hc/en-us/articles/9285444325914-Announcing-new-keyboard-shortcuts-in-Agent-Workspace)) | None | In the case dialog: `J/K` next/previous case, `A` approve, `R` reject (focus the reason) |
| Open item in a preview pane, not a modal | Intercom row opens preview on the right | Modal dialog per case | On desktop a split pane with the queue on the start side |
| Oldest first with age visible | Ours sorts oldest first | Shows only the submit date | Show "ממתין 3 ימים" and highlight past a threshold |
| Operator shell | None seen | Operator layout has no mobile bottom bar, no sign-out confirm, tabs are plain links with `style` | Reuse the console frame with an operator section list and counts |

## 8. Hebrew wording glossary

Only labels actually seen are listed as seen. Back, cancel, delete confirmation, "no results" and the error wording were
not found on any fetched page; those rows give our current wording and are marked unverified for the market.

| English concept | Hebrew seen (who) | Source |
|---|---|---|
| Log in / Sign up | כניסה / הרשמה (Morning, iCount) | [Morning](https://www.greeninvoice.co.il), [iCount](https://www.icount.co.il) |
| Free trial | חודש התנסות חינם (Morning) | [Morning](https://www.greeninvoice.co.il/authorized-dealer/) |
| Confirm (cookie/dialog button) | אישור (Morning) | [Morning](https://www.greeninvoice.co.il) |
| Send (form button) | שליחה (Morning) | [Morning](https://www.greeninvoice.co.il) |
| Close | סגור (iCount) | [iCount](https://www.icount.co.il) |
| Continue | אפשר להתקדם (iCount) | [iCount](https://www.icount.co.il) |
| Settings | הגדרות (Wolt); הגדרות העסק, הגדרות החשבון (Morning) | [Wolt](https://wolt.com/he/me/settings), [Morning](https://www.greeninvoice.co.il/help-center/permissions-actions/) |
| Personal details / Payment methods | פרטים אישיים / אמצעי תשלום (Wolt) | [Wolt](https://wolt.com/he/me/settings) |
| My subscription | המינוי שלי (Wolt, page heading) | [Wolt](https://wolt.com/he/me/subscription/65cf15cf2a7f21df67a775bc) |
| Subscription (plan) | מינוי (iCount) | [iCount](https://www.icount.co.il) |
| Pricing | מחירון (Morning) | [Morning](https://www.greeninvoice.co.il) |
| Standing order / direct debit | הוראת קבע (iCount) | [iCount](https://www.icount.co.il) |
| Permissions | הרשאות, הוספת הרשאות (Morning) | [Morning](https://www.greeninvoice.co.il/help-center/permissions-actions/) |
| Save as draft | שמירה לטיוטה (Morning) | [Morning](https://www.greeninvoice.co.il/help-center/permissions-actions/) |
| Cancel a document | ביטול מסמך; להתחיל את תהליך הביטול (Morning) | [Morning](https://www.greeninvoice.co.il/help-center/tax-invoice-receipt-cancel/) |
| Delete (object) | מחיקת טיוטה, מחיקת ספק (Morning) | [Morning](https://www.greeninvoice.co.il/help-center/permissions-actions/) |
| Issue a document | הפקת מסמך (Morning) | [Morning](https://www.greeninvoice.co.il/help-center/tax-invoice-receipt-cancel/) |
| Help centre categories | צעדים ראשונים, הגדרות החשבון, ניהול שוטף ודוחות (Morning) | [Morning help](https://www.greeninvoice.co.il/help-center/) |
| Terms / Privacy / Accessibility statement | תנאי שימוש / פרטיות / הצהרת נגישות (Morning) | [Morning](https://www.greeninvoice.co.il) |
| Knowledge centre / Contact | מרכז הידע / יצירת קשר, צרו קשר (Morning) | [Morning](https://www.greeninvoice.co.il) |
| Cancellation policy | מדיניות ביטול עסקה (Wolt, named in search snippets) | [Wolt Israel search result](https://wolt.com/he/isr) |
| Back, Save, Cancel, "No results", Error | Not seen. Our current: "חזרה" style via icon labels like "לכל הפניות", "שמירה", "נסו שוב", "אין פניות כאן" | Unverified against the market |

Observations: Morning names the object in the action ("ביטול מסמך", "מחיקת טיוטה") instead of a bare "ביטול" or "מחיקה".
We should do the same in dialogs ("מחיקת תגית", "ביטול הזמנה"). Morning uses plural-imperative and noun forms ("הפקת",
"שמירה"); our "נסו שוב" (plural imperative) matches the tone of the market's marketing pages.

## What to do next (suggested order)

1. `PageHeader` with back and URL-held filters (findings 3, 2), one PR.
2. Counts: segment counts in the inbox, a counts endpoint for the operator landing (findings 1, 4).
3. Operator table + preview + `J/K/A/R` shortcuts (finding 5).
4. Quick replies in the chat composer and an optional auto-reply (finding 6; needs owner decision on cost and tone).
5. Rename dialog actions to "verb + object" in Hebrew (finding 10).

## Sources opened

- [Thumbtack help (returned empty)](https://help.thumbtack.com/article/how-to-respond-to-customers-quickly)
- [Thumbtack for Professionals, App Store](https://apps.apple.com/us/app/-/id908795016)
- [Thumbtack community: response time](https://community.thumbtack.com/discussion/1898/response-time-front-desk)
- [Angi help via search (two articles 404 on fetch)](https://intercom.help/angi/en/articles/5088050-how-to-respond-to-a-lead-or-claimed-deal)
- [Yelp for Business Owners, App Store](https://apps.apple.com/app/id936983378)
- [Google Business Profile: manage reviews](https://support.google.com/business/answer/3474050?hl=en)
- [Google Business Profile: read and reply](https://support.google.com/business/answer/9075681)
- [Shopify: viewing and filtering orders](https://help.shopify.com/manual/orders/search-view-print-orders)
- [Shopify Polaris hub (no index-table guidance)](https://shopify.dev/docs/api/polaris)
- [Wolt Merchant App guide](https://merchant.wolt.com/en/est/learning-center/use-wolt-merchant-app)
- [Wolt Hebrew settings](https://wolt.com/he/me/settings)
- [Wolt Hebrew subscription (shell only)](https://wolt.com/he/me/subscription/65cf15cf2a7f21df67a775bc)
- [Booksy back-to-business checklist (search snippet only)](https://biz.booksy.com/en-gb/blog/your-back-to-business-101-checklist)
- [Calendly: manage event types](https://calendly.com/help/how-to-organize-and-manage-your-event-types)
- [Morning home](https://www.greeninvoice.co.il), [authorized dealer](https://www.greeninvoice.co.il/authorized-dealer/), [help centre](https://www.greeninvoice.co.il/help-center/), [permissions](https://www.greeninvoice.co.il/help-center/permissions-actions/), [cancel invoice](https://www.greeninvoice.co.il/help-center/tax-invoice-receipt-cancel/)
- [iCount home](https://www.icount.co.il)
- [Intercom inbox explained](https://www.intercom.com/help/en/articles/6258745-the-inbox-explained)
- [Zendesk agent interface (search result)](https://support.zendesk.com/hc/en-us/articles/4408883355546-Introduction-to-the-Support-agent-interface-standard-agent-interface)
