using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Notifications.Domain;

namespace ProMarket.Platform.Modules.Notifications.Application;

/// <summary>
/// The words of one notification (docs/30 section 13 step 7): the studio's active template for the kind and channel,
/// else the platform default, filled with the organization's and the person's values. Used when the inbox
/// item is written and when its push goes out; works under the application and the platform role.
/// </summary>
public static class NotificationTexts
{
    /// <summary>Null for a kind without a template (`session.message`, `studio.announcement`).</summary>
    public static async Task<TemplateWords?> RenderAsync(
        UnitOfWork unitOfWork,
        Guid organizationId,
        Guid personId,
        string kind,
        string channel,
        CancellationToken cancellationToken,
        IReadOnlyDictionary<string, string>? extraValues = null)
    {
        if (TemplateCatalog.Find(kind) is not { } templated)
        {
            return null;
        }

        var words = await ActiveAsync(unitOfWork, organizationId, kind, TemplateCatalog.DefaultLocale, channel, cancellationToken)
            ?? TemplateCatalog.Default(templated, channel);
        var values = await ValuesAsync(unitOfWork, organizationId, personId, cancellationToken);
        foreach (var (name, value) in extraValues ?? new Dictionary<string, string>())
        {
            values[name] = value;
        }

        return channel == TemplateCatalog.Push ? TemplateText.RenderPush(words, values) : TemplateText.RenderInbox(words, values);
    }

    /// <summary>The studio's active words for one channel, or null when it uses the default.</summary>
    public static async Task<TemplateWords?> ActiveAsync(UnitOfWork unitOfWork, Guid organizationId, string kind, string locale, string channel, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            "SELECT coalesce(subject, ''), body FROM notifications.templates WHERE organization_id = $1 AND kind = $2 AND locale = $3 AND channel = $4 AND status = 'active'",
            organizationId, kind, locale, channel);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        return await reader.ReadAsync(cancellationToken) ? new TemplateWords(reader.GetString(0), reader.GetString(1)) : null;
    }

    private static async Task<Dictionary<string, string>> ValuesAsync(
        UnitOfWork unitOfWork, Guid organizationId, Guid personId, CancellationToken cancellationToken)
    {
        // The class and pass values (session.*, pass.*) went with the scheduling module (docs/57 SR-6); a template that
        // still names them renders them as missing, like any value without data.
        var values = new Dictionary<string, string>(StringComparer.Ordinal)
        {
            ["link.preferences"] = "/profile/notifications",
            ["link.session"] = "/inbox"
        };

        await using var command = unitOfWork.Command(
            """
            SELECT o.display_name, pe.display_name
            FROM organizations.organizations o
            LEFT JOIN people.people pe ON pe.organization_id = o.id AND pe.id = $2
            WHERE o.id = $1
            """,
            organizationId, personId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
        {
            return values;
        }

        values["studio.name"] = reader.GetString(0);
        if (!await reader.IsDBNullAsync(1, cancellationToken))
        {
            values["person.firstName"] = reader.GetString(1).Trim().Split(' ', 2)[0];
        }

        return values;
    }
}
