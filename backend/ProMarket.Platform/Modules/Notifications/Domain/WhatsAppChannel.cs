using System.Globalization;
using System.Text;

namespace ProMarket.Platform.Modules.Notifications.Domain;

/// <summary>Who a WhatsApp template is for: the business's staff (console links) or the customer (app links).</summary>
public enum WhatsAppAudience
{
    Business,
    Customer
}

/// <summary>
/// One approved Meta template (docs/56 section 2.1): its name at Meta, its category, the Hebrew words submitted for
/// approval with `{{1}}`-style variables, the values those variables take (in order), and its URL button, whose
/// dynamic suffix the delivery fills in. The words here are what is submitted; Meta keeps its own copy, so a change
/// here means a new template (a new name) submitted and approved before the code uses it.
/// </summary>
public sealed record WhatsAppTemplate(
    string Kind,
    string Name,
    WhatsAppAudience Audience,
    string Body,
    IReadOnlyList<string> Variables,
    string ButtonText,
    string ButtonUrlPattern,
    string Footer)
{
    public const string Category = "UTILITY";
}

/// <summary>
/// The marketplace kinds that may go by WhatsApp and their templates. Every other kind stays in the app and on push.
/// </summary>
public static class WhatsAppTemplates
{
    public const string Language = "he";

    /// <summary>Shown under every template; a "STOP" or "הסר" answer withdraws the consent (the webhook).</summary>
    public const string Footer = "להפסקת ההודעות בוואטסאפ השיבו הסר";

    public static readonly IReadOnlyList<WhatsAppTemplate> All =
    [
        new("inquiry.new", "promarket_inquiry_new", WhatsAppAudience.Business,
            "פנייה חדשה ל{{1}}: {{2}} ב{{3}}. הפרטים והצ׳אט עם הלקוח מחכים בתיבת הפניות.",
            ["business.name", "trade.name", "city.name"],
            "לפנייה", "https://<console-host>/o/{{1}}", Footer),
        new("inquiry.reply", "promarket_inquiry_reply", WhatsAppAudience.Customer,
            "התקבלה תשובה מ{{1}} לפנייה שלך. התשובה מחכה בצ׳אט של הפנייה.",
            ["business.name"],
            "לתשובה", "https://<app-host>/me/inquiries/{{1}}", Footer),
        new("review.request", "promarket_review_request", WhatsAppAudience.Customer,
            "איך הייתה העבודה עם {{1}}? נשמח לדירוג שלך. הדירוג עוזר ללקוחות אחרים לבחור בעל מקצוע.",
            ["business.name"],
            "לדירוג", "https://<app-host>/me/inquiries/{{1}}", Footer)
    ];

    private static readonly Dictionary<string, WhatsAppTemplate> ByKind = All.ToDictionary(t => t.Kind, StringComparer.Ordinal);

    public static IReadOnlyList<string> Kinds { get; } = [.. All.Select(t => t.Kind)];

    public static WhatsAppTemplate? Find(string kind) => ByKind.GetValueOrDefault(kind);

    /// <summary>
    /// The URL button's dynamic part: `&lt;business slug&gt;/inquiries/&lt;id&gt;` for the console, the inquiry id for the app.
    /// </summary>
    public static string ButtonSuffix(WhatsAppTemplate template, string businessSlug, Guid inquiryId) =>
        template.Audience == WhatsAppAudience.Business
            ? $"{businessSlug}/inquiries/{inquiryId.ToString("D", CultureInfo.InvariantCulture)}"
            : inquiryId.ToString("D", CultureInfo.InvariantCulture);

    /// <summary>
    /// A variable's value as Meta takes it: one line, no tabs, no run of more than three spaces, at most 60 characters,
    /// never empty (Meta refuses an empty parameter).
    /// </summary>
    public static string Parameter(string? value)
    {
        var builder = new StringBuilder();
        var spaces = 0;
        foreach (var c in (value ?? string.Empty).Trim())
        {
            if (char.IsWhiteSpace(c))
            {
                if (++spaces > 1)
                {
                    continue;
                }

                builder.Append(' ');
                continue;
            }

            spaces = 0;
            builder.Append(c);
        }

        var text = builder.ToString().Trim();
        if (text.Length > 60)
        {
            text = text[..59].TrimEnd() + "…";
        }

        return text.Length == 0 ? "-" : text;
    }

    /// <summary>The template's words with the values in, for the local sender's log and the docs. Never sent.</summary>
    public static string Render(WhatsAppTemplate template, IReadOnlyList<string> values)
    {
        var text = template.Body;
        for (var i = 0; i < values.Count; i++)
        {
            text = text.Replace("{{" + (i + 1).ToString(CultureInfo.InvariantCulture) + "}}", values[i], StringComparison.Ordinal);
        }

        return text;
    }
}

/// <summary>What the router knows about one marketplace request for one person, times already local.</summary>
public sealed record WhatsAppRouteInput(string Kind, bool PhoneVerified, bool Consented, QuietWindow Quiet, DateTime LocalNow);

/// <summary>
/// The WhatsApp line of one request (docs/56 section 2.1), as a pure function: only the template kinds; never without
/// the person's opt-in for the number they verified; inside quiet hours it waits until they end (none of these is
/// about to start). Rate limits are checked when the line is sent, not here.
/// </summary>
public static class WhatsAppRouter
{
    public const string Channel = "whatsapp";

    public static RouteDecision Route(WhatsAppRouteInput input)
    {
        if (WhatsAppTemplates.Find(input.Kind) is null)
        {
            return Skipped("channel_unavailable");
        }

        if (!input.PhoneVerified)
        {
            return Skipped("undeliverable");
        }

        if (!input.Consented)
        {
            return Skipped("no_consent");
        }

        return input.Quiet.Contains(TimeOnly.FromDateTime(input.LocalNow))
            ? new RouteDecision(Channel, "queued", null, NotificationRouter.WindowEnd(input.Quiet, input.LocalNow))
            : new RouteDecision(Channel, "queued", null, null);
    }

    private static RouteDecision Skipped(string reason) => new(Channel, "skipped", reason, null);
}

/// <summary>
/// The caps on WhatsApp messages (configuration `WhatsApp:&lt;name&gt;`), so a burst of inquiries or a bug can never run up
/// Meta's bill: per recipient an hour and a day, and for the whole platform a day. A line over a cap is skipped as
/// `rate_limited` and the person still gets the in-app notice and push. <see cref="SendsDisabled"/>
/// (`WhatsApp:SendsDisabled=true`) is the manual kill switch, as OPS-1's `PhoneSignIn:SendsDisabled` for codes: no
/// WhatsApp line is made and every notice goes to the app and push as before M-7.
/// </summary>
public sealed record WhatsAppLimits(int PerRecipientPerHour, int PerRecipientPerDay, int PlatformPerDay, bool SendsDisabled = false)
{
    public static readonly WhatsAppLimits Defaults = new(PerRecipientPerHour: 5, PerRecipientPerDay: 20, PlatformPerDay: 300);

    public bool Allows(int recipientLastHour, int recipientLastDay, int platformLastDay) =>
        recipientLastHour < PerRecipientPerHour && recipientLastDay < PerRecipientPerDay && platformLastDay < PlatformPerDay;

    public static WhatsAppLimits From(Func<string, string?> setting) => new(
        Read(setting, nameof(PerRecipientPerHour), Defaults.PerRecipientPerHour),
        Read(setting, nameof(PerRecipientPerDay), Defaults.PerRecipientPerDay),
        Read(setting, nameof(PlatformPerDay), Defaults.PlatformPerDay),
        bool.TryParse(setting($"WhatsApp:{nameof(SendsDisabled)}") ?? setting($"WhatsApp__{nameof(SendsDisabled)}"), out var disabled) && disabled);

    private static int Read(Func<string, string?> setting, string name, int fallback) =>
        int.TryParse(setting($"WhatsApp:{name}") ?? setting($"WhatsApp__{name}"), NumberStyles.None, CultureInfo.InvariantCulture, out var value) && value > 0
            ? value
            : fallback;
}

/// <summary>The words a person agrees to (docs/56 section 2.1); the version is stored with every consent event.</summary>
public static class WhatsAppConsentText
{
    public const string Version = "wa-2026-12-25";

    public static readonly IReadOnlyList<string> Sources = ["contact_form", "customer_settings", "console_settings", "whatsapp_reply"];

    /// <summary>"STOP" and its Hebrew forms, as a whole answer.</summary>
    public static bool IsStop(string? text) =>
        (text ?? string.Empty).Trim().Trim('.', '!').ToLowerInvariant() is "stop" or "unsubscribe" or "הסר" or "הסרה" or "עצור" or "הפסק";
}
