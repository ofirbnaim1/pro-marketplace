using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using ProMarket.Platform.BuildingBlocks.Errors;

namespace ProMarket.Platform.Modules.Notifications.Domain;

/// <summary>A subject (the inbox title, the push title) and a Markdown-light body with `{{variables}}`.</summary>
public sealed record TemplateWords(string Subject, string Body);

/// <summary>A kind a studio may word (docs/30 section 13 step 7): its group, closed variables and platform defaults.</summary>
public sealed record TemplatedKind(string Kind, string Group, IReadOnlyList<string> Variables, TemplateWords Inbox, TemplateWords Push);

/// <summary>
/// The templated kinds and their platform defaults, kept in code (migration 0014: "part one renders the platform
/// defaults from code"). The Hebrew defaults read like the apps' own text before step 7, so nothing changes for a
/// studio that never edits. `session.message` and `studio.announcement` carry the staff's text and have none.
/// </summary>
public static class TemplateCatalog
{
    public const string Inbox = "inbox";
    public const string Push = "push";
    public const string DefaultLocale = "he";

    public static readonly IReadOnlyList<string> Channels = [Inbox, Push];
    public static readonly IReadOnlyList<string> Locales = ["he", "en"];

    private static readonly string[] Common = ["person.firstName", "studio.name", "link.preferences"];
    private static readonly string[] Session = [.. Common, "session.classTypeName", "session.startsLocal", "session.room", "link.session"];
    private static readonly string[] Pass = [.. Common, "pass.entriesLeft"];

    private const string ClassLine = "{{session.classTypeName}}, {{session.startsLocal}}";

    private static readonly IReadOnlyList<TemplatedKind> All =
    [
        Class("booking.promoted", "התפנה מקום ונרשמת", "נרשמת אוטומטית מרשימת ההמתנה, ונוצלה כניסה מהכרטיסייה."),
        Class("booking.promotion_failed", "התפנה מקום, אבל אין כרטיסייה בתוקף", "לכן יצאת מרשימת ההמתנה. כדי להירשם, פנו לסטודיו."),
        Class("booking.moved", "הסטודיו העביר אותך לשיעור אחר", "המקום שלך עבר לשיעור הזה, עם אותה כניסה: לא נוצלה כניסה נוספת."),
        Class("session.cancelled", "הסטודיו ביטל שיעור", "אם נרשמת, הכניסה חזרה אליך."),
        Class("waitlist.expired", "לא התפנה מקום", "השיעור התחיל ורשימת ההמתנה נסגרה. לא נוצלה כניסה."),
        new("pass.frozen", NotificationGroups.Bookings, [.. Pass, "pass.frozenUntil"],
            new("הסטודיו הקפיא את המנוי שלך", "בימי ההקפאה אי אפשר להירשם לשיעורים, והתוקף של המנוי הוארך באותו מספר ימים."),
            new("המנוי הוקפא", "הפרטים בתיבת ההודעות באפליקציה.")),
        Class("reminder.class_tomorrow", "תזכורת: יש לך שיעור מחר", "אם התוכניות השתנו, אפשר לבטל בעמוד השיעור ולפנות את המקום."),
        Class("reminder.class_soon", "תזכורת: השיעור מתחיל בקרוב", "כל הפרטים בעמוד השיעור."),
        PassKind("reminder.pass_ending", "המנוי או הכרטיסייה עומדים לפוג", "כדי להמשיך להירשם לשיעורים, פנו לסטודיו לחידוש."),
        PassKind("reminder.entries_low", "נשארו מעט כניסות בכרטיסייה", "כדי להמשיך להירשם לשיעורים, פנו לסטודיו לכרטיסייה חדשה."),
        // Stage B of studio marketing (docs/37 section 8): an event a week ahead, a milestone, a friend's first class.
        Class("reminder.event_week", "תזכורת: האירוע בעוד שבוע", "כל הפרטים בעמוד האירוע. אם התוכניות השתנו, אפשר לבטל שם ולפנות את המקום."),
        new("member.milestone", NotificationGroups.Celebrations, Common,
            new("הגעת לאבן דרך ב{{studio.name}}", "הכרטיס שלך מוכן, אם בא לך לשתף."),
            new("הגעת לאבן דרך ב{{studio.name}}", "הכרטיס שלך מוכן באפליקציה.")),
        new("member.referral_rewarded", NotificationGroups.Celebrations, Common,
            new("חברה שהזמנת הגיעה לשיעור הראשון", "תודה שהבאת אותה. קיבלת כרטיסייה מהסטודיו, והיא כבר אצלך בפרופיל."),
            new("חברה שהזמנת הגיעה לשיעור הראשון", "קיבלת כרטיסייה מהסטודיו.")),
        // Inquiries and their chat (docs/56 section 2, task M-5): to the business's staff and to the customer.
        new("inquiry.new", NotificationGroups.Bookings, Common,
            new("פנייה חדשה מלקוח", "לקוח שלח פנייה ל{{studio.name}}. כדאי לענות מהר: לקוחות בוחרים את מי שעונה ראשון."),
            new("פנייה חדשה מלקוח", "הפרטים בתיבת הפניות.")),
        new("inquiry.message", NotificationGroups.Bookings, Common,
            new("הודעה חדשה מלקוח", "יש הודעה חדשה בפנייה ל{{studio.name}}."),
            new("הודעה חדשה מלקוח", "ההודעה מחכה בתיבת הפניות.")),
        new("inquiry.reply", NotificationGroups.Bookings, Common,
            new("{{studio.name}} ענו לפנייה שלך", "התשובה מחכה ב„הפניות שלי”."),
            new("{{studio.name}} ענו לפנייה שלך", "התשובה מחכה ב„הפניות שלי”.")),
        // Rule R-7 (docs/56 section 1.3, task INQ-2): to the owners when the daily run pauses the business.
        new("business.paused", NotificationGroups.Bookings, Common,
            new("{{studio.name}} הושהה בחיפוש", "שלוש פניות אחרונות לא נענו תוך 24 שעות, ולכן העסק לא מופיע כרגע בחיפוש. כדי לחזור, ענו לפניות שמחכות או לחצו „חזרה לחיפוש” בעמוד העסק."),
            new("{{studio.name}} הושהה בחיפוש", "שלוש פניות לא נענו תוך 24 שעות. ענו להן כדי לחזור לחיפוש.")),
        // Complaints about a job (task TRUST-1, docs/55 section 9): to the owners and admins, then to the customer.
        new("complaint.new", NotificationGroups.Bookings, Common,
            new("דיווח על בעיה מלקוח של {{studio.name}}", "לקוח דיווח על בעיה בעבודה. אפשר להגיב פעם אחת, בתוך שלושה ימי עסקים, במסך „דיווחים” בקונסולה."),
            new("דיווח על בעיה מלקוח", "אפשר להגיב פעם אחת, בתוך שלושה ימי עסקים.")),
        new("complaint.answered", NotificationGroups.Bookings, Common,
            new("{{studio.name}} הגיבו לדיווח שלך", "התגובה מחכה בפנייה ב„הפניות שלי”. הצוות שלנו יחליט בתוך שבעה ימי עסקים."),
            new("{{studio.name}} הגיבו לדיווח שלך", "התגובה מחכה בפנייה ב„הפניות שלי”.")),
        new("complaint.closed", NotificationGroups.Bookings, Common,
            new("הדיווח שלך על {{studio.name}} טופל", "הצוות שלנו סגר את הדיווח. ההחלטה וההסבר מחכים בפנייה ב„הפניות שלי”."),
            new("הדיווח שלך טופל", "ההחלטה מחכה בפנייה ב„הפניות שלי”.")),
        new("complaint.decided", NotificationGroups.Bookings, Common,
            new("הדיווח על {{studio.name}} נסגר", "הצוות שלנו סגר דיווח של לקוח. ההחלטה וההסבר מחכים במסך „דיווחים” בקונסולה."),
            new("הדיווח נסגר", "ההחלטה מחכה במסך „דיווחים”.")),
        // Licences and the "מורשה" badge (task TRUST-1, docs/55 section 10): to the owners.
        new("business.licence_decided", NotificationGroups.Bookings, Common,
            new("הרישיון של {{studio.name}} נבדק", "הצוות שלנו סיים לבדוק את הרישיון שהוגש. התוצאה במסך „אימות העסק” בקונסולה."),
            new("הרישיון נבדק", "התוצאה במסך „אימות העסק”.")),
        new("business.licence_expiring", NotificationGroups.Bookings, Common,
            new("הרישיון של {{studio.name}} עומד לפוג", "הרישיון יפוג בתוך 30 יום. כדי להישאר „מורשה” ולהמשיך להופיע בחיפוש, הגישו את הרישיון המחודש במסך „אימות העסק”."),
            new("הרישיון עומד לפוג", "הגישו רישיון מחודש במסך „אימות העסק”.")),
        new("business.licence_expired", NotificationGroups.Bookings, Common,
            new("הרישיון של {{studio.name}} פג", "תג „מורשה” הוסר, ועסק במקצוע שדורש רישיון לא מופיע בחיפוש בלי רישיון בתוקף. הגישו רישיון מחודש במסך „אימות העסק”."),
            new("הרישיון פג", "תג „מורשה” הוסר. הגישו רישיון מחודש.")),
        // A review request after an inquiry (docs/55 section 3.1): the link opens from the inquiry in "My inquiries".
        new("review.request", NotificationGroups.Bookings, Common,
            new("איך היה עם {{studio.name}}?", "נשמח שתדרגו את העבודה. הדירוג עוזר ללקוחות אחרים לבחור, ואפשר לכתוב אותו מהפנייה ב„הפניות שלי”."),
            new("איך היה עם {{studio.name}}?", "אפשר לדרג את העבודה מהפנייה ב„הפניות שלי”."))
    ];

    private static readonly Dictionary<string, TemplatedKind> ByKind = All.ToDictionary(k => k.Kind, StringComparer.Ordinal);

    /// <summary>The demo studio's values, for the console's preview (no real person's data).</summary>
    public static readonly IReadOnlyDictionary<string, string> SampleValues = new Dictionary<string, string>(StringComparer.Ordinal)
    {
        ["person.firstName"] = "נועה",
        ["studio.name"] = "סטודיו לדוגמה",
        ["link.preferences"] = "/profile/notifications",
        ["session.classTypeName"] = "יוגה ויניאסה",
        ["session.startsLocal"] = "יום רביעי, 21.10, בשעה 18:30",
        ["session.room"] = "האולם הגדול",
        ["link.session"] = "/classes/00000000-0000-7000-8000-000000000001",
        ["pass.entriesLeft"] = "2",
        ["pass.frozenUntil"] = "יום ראשון, 1.11"
    };

    public static IReadOnlyList<TemplatedKind> Kinds => All;

    public static TemplatedKind? Find(string kind) => ByKind.GetValueOrDefault(kind);

    /// <summary>The platform default; English has none yet, so it falls back to Hebrew.</summary>
    public static TemplateWords Default(TemplatedKind kind, string channel) => channel == Push ? kind.Push : kind.Inbox;

    private static TemplatedKind Class(string kind, string subject, string body) =>
        new(kind, NotificationGroups.Of(kind), Session, new(subject, body), new(subject, ClassLine));

    private static TemplatedKind PassKind(string kind, string subject, string body) =>
        new(kind, NotificationGroups.Of(kind), Pass, new(subject, body), new(subject, body));
}

/// <summary>
/// Checks and renders template words (docs/30 section 6): variables are `{{name}}` from the kind's closed list, values
/// go in as text, the body is Markdown-light (paragraphs, `**bold**`, `[text](link)`), never HTML.
/// </summary>
public static partial class TemplateText
{
    public const int SubjectMax = 120;
    public const int BodyMax = 2000;
    public const int PushBodyMax = 120;

    [GeneratedRegex(@"\{\{\s*([^{}]*?)\s*\}\}", RegexOptions.None, 100)]
    private static partial Regex Variable();

    [GeneratedRegex(@"\[([^\]]*)\]\([^)]*\)", RegexOptions.None, 100)]
    private static partial Regex Link();

    [GeneratedRegex(@"\s+", RegexOptions.None, 100)]
    private static partial Regex Spaces();

    [GeneratedRegex(@"\n\s*\n", RegexOptions.None, 100)]
    private static partial Regex Paragraph();

    /// <summary>Throws 400 `template.invalid` or `template.unknown_variable` naming <paramref name="field"/> (`inbox.subject`, ...).</summary>
    public static void Validate(TemplatedKind kind, TemplateWords words, string field)
    {
        Check(words.Subject, SubjectMax, $"{field}.subject", singleLine: true);
        Check(words.Body, BodyMax, $"{field}.body", singleLine: false);
        foreach (var (text, part) in new[] { (words.Subject, "subject"), (words.Body, "body") })
        {
            foreach (Match match in Variable().Matches(text))
            {
                var name = match.Groups[1].Value;
                if (!kind.Variables.Contains(name, StringComparer.Ordinal))
                {
                    throw new DomainRuleViolationException(
                        ViolationKind.Validation, "template.unknown_variable", $"{{{{{name}}}}} is not a variable of {kind.Kind}.", $"{field}.{part}")
                    {
                        Extensions = new Dictionary<string, object?> { ["variable"] = name }
                    };
                }
            }
        }
    }

    /// <summary>The inbox words: a plain subject and the Markdown-light body with the values neutralized.</summary>
    public static TemplateWords RenderInbox(TemplateWords words, IReadOnlyDictionary<string, string> values) =>
        new(Plain(Fill(words.Subject, values, Raw)), Fill(words.Body, values, Escape).Trim());

    /// <summary>The push words: a plain title and the first paragraph, plain, cut at 120 characters.</summary>
    public static TemplateWords RenderPush(TemplateWords words, IReadOnlyDictionary<string, string> values)
    {
        var first = Paragraph().Split(words.Body.Replace("\r\n", "\n", StringComparison.Ordinal).Trim())[0];
        var body = Plain(Fill(Unmark(first), values, Raw));
        return new(Plain(Fill(words.Subject, values, Raw)), Cut(body, PushBodyMax));
    }

    /// <summary>Cuts by code points, as the console's preview does, so an emoji is never split into a lone surrogate.</summary>
    private static string Cut(string text, int max)
    {
        if (text.EnumerateRunes().Count() <= max)
        {
            return text;
        }

        var kept = new System.Text.StringBuilder();
        foreach (var rune in text.EnumerateRunes().Take(max - 1))
        {
            kept.Append(rune.ToString());
        }

        return string.Concat(kept.ToString().TrimEnd(), "…");
    }

    private static void Check(string text, int max, string field, bool singleLine)
    {
        if (string.IsNullOrWhiteSpace(text) || text.Length > max || (singleLine && text.Contains('\n', StringComparison.Ordinal)))
        {
            throw new DomainRuleViolationException(
                ViolationKind.Validation, "template.invalid", singleLine ? $"Write one line of 1 to {max} characters." : $"Write 1 to {max} characters.", field);
        }
    }

    private static string Fill(string text, IReadOnlyDictionary<string, string> values, Func<string, string> encode) =>
        Variable().Replace(text, m => encode(values.GetValueOrDefault(m.Groups[1].Value) ?? ""));

    private static string Raw(string value) => value;

    /// <summary>A value is text: Markdown-light's own characters are escaped with a backslash, so a name cannot bold or link.</summary>
    private static string Escape(string value)
    {
        var builder = new StringBuilder(value.Length);
        foreach (var c in value)
        {
            if (c is '\\' or '*' or '[' or ']' or '(' or ')')
            {
                builder.Append('\\');
            }

            builder.Append(c);
        }

        return builder.ToString();
    }

    private static string Unmark(string text) => Link().Replace(text, m => m.Groups[1].Value).Replace("**", "", StringComparison.Ordinal);

    private static string Plain(string text) => Spaces().Replace(text, " ").Trim();
}

/// <summary>Dates in words that read right to left (docs/30 section 6): "יום רביעי, 21.10, בשעה 18:30", never a dash.</summary>
public static class TemplateDates
{
    private static readonly string[] HebrewDays = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];

    public static string Day(DateOnly date) =>
        $"יום {HebrewDays[(int)date.DayOfWeek]}, {date.Day.ToString(CultureInfo.InvariantCulture)}.{date.Month.ToString(CultureInfo.InvariantCulture)}";

    public static string StartsLocal(DateTimeOffset startsAt, TimeZoneInfo zone)
    {
        var local = TimeZoneInfo.ConvertTime(startsAt, zone);
        return $"{Day(DateOnly.FromDateTime(local.DateTime))}, בשעה {local.ToString("HH:mm", CultureInfo.InvariantCulture)}";
    }
}
