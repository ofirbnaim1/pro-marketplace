using ProMarket.Platform.BuildingBlocks.Errors;

namespace ProMarket.Platform.Modules.Marketplace.Domain;

/// <summary>An inquiry's text fields after validation.</summary>
public sealed record CleanInquiry(Guid TradeId, Guid CityId, string Description, string Urgency, string? PreferredTime, string? Neighbourhood);

/// <summary>
/// How many photos the chat takes (task INQ-2, docs/56 section 1.2): <see cref="PerMessage"/> in one send (the contact
/// form's photos, or one chat message), <see cref="PerInquiryPerSide"/> over the whole inquiry from each side (finished
/// or not). `INQUIRY_PHOTOS_PER_MESSAGE` sets the first (1 to 10, default 5).
/// </summary>
public sealed record InquiryPhotoLimits(int PerMessage, int PerInquiryPerSide)
{
    public const int DefaultPerMessage = 5;
    public const int MaxPerMessage = 10;

    public static InquiryPhotoLimits Default { get; } = new(DefaultPerMessage, 30);

    public static InquiryPhotoLimits From(Func<string, string?> setting) =>
        int.TryParse(setting("INQUIRY_PHOTOS_PER_MESSAGE"), System.Globalization.NumberStyles.Integer, System.Globalization.CultureInfo.InvariantCulture, out var perMessage)
            && perMessage is >= 1 and <= MaxPerMessage
            ? Default with { PerMessage = perMessage }
            : Default;
}

/// <summary>What one send writes: the photos, one message each, in order, and the text on the last message (or alone).</summary>
public sealed record CleanMessage(string? Body, IReadOnlyList<Guid> MediaIds);

/// <summary>
/// The rules of an inquiry and its chat (docs/56 section 1, docs/51 rules R-3 to R-7), as pure functions: field limits,
/// the statuses each side may set, and the abuse limits the service counts against.
/// </summary>
public static class InquiryRules
{
    public const int DescriptionMin = 10;
    public const int DescriptionMax = 1500;
    public const int ShortTextMax = 80;
    public const int MessageMax = 2000;

    /// <summary>docs/56 section 1: at most 5 inquiries per customer per day and 2 per business per customer per week.</summary>
    public const int PerCustomerPerDay = 5;
    public const int PerBusinessPerWeek = 2;

    /// <summary>Messages one account may send in an hour, across its conversations; a person typing never gets near it.</summary>
    public const int MessagesPerHour = 120;

    /// <summary>New inquiries from one address in an hour, before any account is counted.</summary>
    public const int InquiriesPerAddressPerHour = 20;

    public static readonly IReadOnlyList<string> Urgencies = ["today", "this_week", "flexible"];

    public static readonly IReadOnlyList<string> Statuses = ["new", "contacted", "quoted", "won", "lost", "closed"];

    /// <summary>What the business may set by hand; `new` is only ever the start.</summary>
    public static readonly IReadOnlyList<string> BusinessStatuses = ["contacted", "quoted", "won", "lost", "closed"];

    public static CleanInquiry Inquiry(Guid? tradeId, Guid? cityId, string? description, string? urgency, string? preferredTime, string? neighbourhood)
    {
        var trade = tradeId ?? throw Invalid("inquiry.trade_required", "Choose what the job is.", "tradeId");
        var city = cityId ?? throw Invalid("inquiry.city_required", "Choose the city.", "cityId");
        var text = (description ?? string.Empty).Trim();
        if (text.Length < DescriptionMin)
        {
            throw Invalid("inquiry.description_too_short", "Describe the job in a few words.", "description");
        }

        if (text.Length > DescriptionMax)
        {
            throw Invalid("inquiry.description_too_long", "The description is at most 1500 characters.", "description");
        }

        if (urgency is null || !Urgencies.Contains(urgency))
        {
            throw Invalid("inquiry.urgency_invalid", "Choose how urgent it is.", "urgency");
        }

        return new CleanInquiry(
            trade,
            city,
            text,
            urgency,
            Optional(preferredTime, "inquiry.preferred_time_too_long", "preferredTime"),
            Optional(neighbourhood, "inquiry.neighbourhood_too_long", "neighbourhood"));
    }

    public static string Message(string? body)
    {
        var text = (body ?? string.Empty).Trim();
        if (text.Length == 0)
        {
            throw Invalid("message.body_required", "Write a message.", "body");
        }

        if (text.Length > MessageMax)
        {
            throw Invalid("message.body_too_long", "A message is at most 2000 characters.", "body");
        }

        return text;
    }

    /// <summary>A send: text, photos or both; at most <paramref name="perMessage"/> photos, each once.</summary>
    public static CleanMessage Message(string? body, IReadOnlyList<Guid>? mediaIds, int perMessage)
    {
        var photos = (mediaIds ?? []).ToList();
        if (photos.Count == 0)
        {
            return new CleanMessage(Message(body), []);
        }

        if (photos.Count > perMessage)
        {
            throw Invalid("message.too_many_photos", $"Send at most {perMessage} photos at once.", "mediaIds");
        }

        if (photos.Distinct().Count() != photos.Count || photos.Contains(Guid.Empty))
        {
            throw Invalid("message.photo_invalid", "Send each photo once.", "mediaIds");
        }

        var text = body?.Trim();
        if (text is { Length: > MessageMax })
        {
            throw Invalid("message.body_too_long", "A message is at most 2000 characters.", "body");
        }

        return new CleanMessage(string.IsNullOrEmpty(text) ? null : text, photos);
    }

    public static string BusinessStatus(string? status) =>
        status is not null && BusinessStatuses.Contains(status)
            ? status
            : throw Invalid("inquiry.status_invalid", "Choose one of the statuses.", "status");

    /// <summary>A closed inquiry takes no messages until the business reopens it.</summary>
    public static bool AcceptsMessages(string status) => status != "closed";

    /// <summary>The first line of a list row: the last message, cut at a word near 120 characters.</summary>
    public static string Preview(string text)
    {
        var flat = string.Join(' ', text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        if (flat.Length <= 120)
        {
            return flat;
        }

        var cut = flat.LastIndexOf(' ', 119);
        return (cut > 60 ? flat[..cut] : flat[..119]) + "…";
    }

    private static string? Optional(string? value, string code, string field)
    {
        var text = value?.Trim();
        if (string.IsNullOrEmpty(text))
        {
            return null;
        }

        return text.Length <= ShortTextMax ? text : throw Invalid(code, "At most 80 characters.", field);
    }

    private static DomainRuleViolationException Invalid(string code, string title, string field) =>
        new(ViolationKind.Validation, code, title, field);
}
