# Customer app benchmark, December 2026

Scope: the customer side of ProMarket (search, results, business page, contact, inquiries, reviews). Compared with
Midrag, HaMaktzoanim (pro.co.il), Thumbtack, Angi, Checkatrade, Yelp, Airbnb, Wolt, Google Maps and Booking.

**How reliable this is.** The research tool returns page text only (no rendering). What it opened is marked
"seen". Midrag's site, Checkatrade, Yelp and Angi answered 403; Thumbtack, Booking and Wolt returned scripts and no
content; Google Maps was not tested. Layout patterns (sticky bars, list/grid, bottom sheets, bottom navigation,
back arrows) are therefore marked "known" when they come from the apps' well-documented standard behavior rather than
from a page we read. Treat "known" as a working assumption, and check the apps themselves when it matters.

## Patterns, gaps and fixes

| Pattern | Who does it | Our gap (before) | Fix in this PR |
|---|---|---|---|
| Back arrow in the header of every inner page, history aware, falls back to a parent | Known: Wolt, Google Maps, Airbnb, Booking, Thumbtack apps. Seen: pro.co.il uses a breadcrumb ("בעלי מקצוע > חשמלאים > ...") on city pages | None on the business page, contact form, results, sign-in, 404, statements; the chat and notifications each had their own copy | One `BackButton` (RTL: chevron to the right, label "חזרה"), `history -1` when the app has an earlier page, else the parent path; in the directory header and on every non-root screen |
| Results count above the list | Seen: Airbnb Hebrew ("מעל 1,000 בתים"), Midrag review lists ("מציג ... מתוך 19") | No count | "נמצאו 7 בעלי מקצוע" / "מוצגים 20 בעלי מקצוע" |
| Sort control | Seen: pro.co.il city page "סדר לפי" with availability, seniority, number of reviews, weighted rating | Fixed ranking only | Sort: מומלצים, דירוג גבוה, הכי הרבה ביקורות, מענה מהיר. The API now takes `sort` with keyset paging per sort |
| Grid / list toggle remembered | Known: Airbnb (map/list), Yelp, Thumbtack and Booking list views; pro.co.il is a list | Cards only | Switch cards / list, kept in `localStorage`; first visit: list on a phone, cards on a computer |
| Card anatomy | Seen: pro.co.il (logo, name, rating + number of reviews, phone button, short description, one quote). Seen: Airbnb (photo, badge, rating with count, price). Known: Thumbtack (price, response, rating, "top pro") | Good base (photo, name, trades, rating, reply time, price-from, cities); verified badge took a full chip line; no compact form | Name with a small "מאומת" tag, trades on one line, rating with count, cities, reply time, price-from; compact row for the list |
| Sticky search / filter bar | Known: Airbnb, Booking, Yelp, Wolt | Top bar and filter scrolled away | Top bar and the toolbar (count, sort, view) stay in view |
| Collapsible search form on results | Known: Booking, Airbnb ("change search" summary) | The full form, 4 fields, filled the first screen on a phone | "שינוי החיפוש" panel, closed on a phone, open on a computer |
| Business page: sticky contact bar on a phone | Known: Thumbtack, Airbnb ("reserve" bar), Booking | The button sat in the hero and scrolled away | Fixed bottom bar with the name, the lowest price and "שליחת פנייה" under 900 px |
| Business page anchors for reviews, prices, photos | Known: Airbnb, Booking, Yelp. Seen: pro.co.il links to the full price list from the results page | One long page | Anchor links under the hero: אודות, עבודות, מחירון, ביקורות |
| Price visible before contact | Seen: pro.co.il price list per trade, "המחירים כוללים מע״מ" | Already there (price-from, price list, price line per city) | Kept; wording unchanged |
| Trust: only verified customers review | Seen: Midrag listing ("רק לקוחות מאומתים יכולים לדרג", ratings on quality, price, timing, personal attention) | Already there (four scores, verified phone, R-4) | Kept; copy shortened |
| Skeletons that match the final layout | Known: Airbnb, Wolt, Yelp | Grey bars of one height | Skeleton cards and rows in the chosen layout; page skeletons keep their shape |
| Empty and error states with one action | Seen: pro.co.il ("עיר לא קיימת, נסה שנית"). Known: Wolt, Google Maps | Present, but wordy ("לא הצלחנו לטעון...") | Short states: what happened, one button. "התוצאות לא נטענו" + "נסו שוב" |
| Bottom navigation on a phone | Known: Wolt, Airbnb, Google Maps | Present for signed-in customers (בית, הפניות שלי, פרופיל) | Kept |
| Phone sign-in with a one-time code and a resend link | Seen: pro.co.il ("שלחו לי את הקוד ב-SMS", "לא קיבלתי קוד, שלחו לי שוב") | Present (WhatsApp code) | Kept |
| Loading text | Seen: pro.co.il "טוען..." | Mixed forms | One form: "טוען ..." |

## Gaps left for later

- A map view of the results and a gallery viewer for work pictures (needs a map provider and cost approval; the
  gallery needs a design for pinch zoom).
- Filters beyond rating (open now, verified only, price range) once the data has them (opening hours arrive with the
  hours PR).
- A favorites list (a separate PR is in the merge train).
- Server-side total count of results (the API pages with a cursor and returns no total, so the count says "מוצגים"
  until the last page).

## Hebrew strings seen (for the copy guide)

pro.co.il: "חפש מקצוען", "תחום: אינסטלטור, חשמלאי...", "אנא בחר עיר", "בעלי מקצוע מומלצים", "חוות דעת אחרונות",
"למחירון המלא", "קרא עוד", "טוען...", "כניסה לאזור האישי", "שלחו לי את הקוד ב-SMS", "לא קיבלתי קוד, שלחו לי שוב",
"המחירים כוללים מע”מ", "סדר לפי", "אינו זמין לשיחה". Midrag: "רק לקוחות מאומתים יכולים לדרג",
"מציג חוות דעת 1 - 10 מתוך 19 חוות דעת רלוונטיות". Airbnb Hebrew: "מסננים", "תוצאות החיפוש", "ביטול ללא קנס".
Observed register: short imperatives, "חוות דעת" for reviews on both Israeli directories (we keep "ביקורת", the term
already agreed in docs/55), no exclamation marks in controls, nouns for buttons ("מסננים"), masculine singular in
pro.co.il ("בחר", "נסה"). We use plural imperatives instead, which read as neutral.
