using System.Security.Cryptography;
using System.Text.RegularExpressions;
using Npgsql;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Audit;

namespace ProMarket.Platform.Modules.Marketing;

/// <summary>
/// A new link: where it leads (SL-1) is `TargetKind`. The class and offer targets (`SessionId`, `TargetId`) went with the
/// scheduling module (docs/57 SR-6) and are refused; the contract drops them in SR-7.
/// </summary>
public sealed record NewMarketingLink(string? Channel, string? Template, Guid? SessionId, string? TargetKind = null, Guid? TargetId = null);

/// <summary>A link with its source code; <paramref name="Slug"/> lets the API write the members-app URL.</summary>
public sealed record MarketingLinkView(
    Guid Id,
    string Code,
    string Channel,
    string? Template,
    Guid? SessionId,
    string Slug,
    DateTimeOffset CreatedAt,
    string TargetKind = "schedule",
    Guid? TargetId = null,
    bool? ShowName = null);

public sealed record SourceCountsView(int Members, int Bookings, int Attended);

public sealed record ChannelSourceView(string Channel, SourceCountsView Counts);

public sealed record LinkSourceView(Guid LinkId, string Code, string Channel, string? Template, Guid? SessionId, DateTimeOffset CreatedAt, SourceCountsView Counts, string TargetKind = "schedule", Guid? TargetId = null);

public sealed record TargetSourceView(string Kind, SourceCountsView Counts);

public sealed record SourceReportView(int Days, IReadOnlyList<ChannelSourceView> ByChannel, IReadOnlyList<LinkSourceView> ByLink, IReadOnlyList<TargetSourceView>? ByTarget = null);

/// <summary>
/// Links that count (docs/37 section 6, MK4): every share gets its own code, and the report "מאיפה הגיעו ההרשמות"
/// counts new members (first touch) per channel and per link, live under RLS. Owners and admins make links
/// (`marketing.publish`). The booking counts and an instructor's links for their own classes (`marketing.publish.own`)
/// went with the scheduling module (docs/57 SR-6): bookings and attended are always 0 until the contract drops them.
/// </summary>
public interface IMarketingLinkService
{
    Task<MarketingLinkView> CreateAsync(TenantContext tenant, NewMarketingLink link, CancellationToken cancellationToken);

    Task<SourceReportView> ReportAsync(TenantContext tenant, int days, CancellationToken cancellationToken);
}

public sealed partial class MarketingLinkService(IDataSourceProvider dataSources) : IMarketingLinkService
{
    public static readonly IReadOnlyList<string> Channels = ["story", "whatsapp", "bio", "poster", "member_card", "referral", "other"];

    /// <summary>
    /// The channels a studio's staff may use. `member_card` and `referral` are a member's own links (me/share-link): a
    /// referral link made by staff would earn its maker the bring-a-friend reward for every newcomer it brings (K5).
    /// </summary>
    public static readonly IReadOnlyList<string> StudioChannels = ["story", "whatsapp", "bio", "poster", "other"];
    private const string Alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
    private const int CodeLength = 8;

    public async Task<MarketingLinkView> CreateAsync(TenantContext tenant, NewMarketingLink link, CancellationToken cancellationToken)
    {
        var channel = link.Channel is not null && StudioChannels.Contains(link.Channel)
            ? link.Channel
            : throw new DomainRuleViolationException(ViolationKind.Validation, "channel.invalid", "Choose where the link goes.", "channel");
        var template = string.IsNullOrWhiteSpace(link.Template) ? null : link.Template.Trim();
        if (template is not null && !TemplatePattern().IsMatch(template))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "template.invalid", "Unknown template.", "template");
        }

        var kind = Target(link);
        if (!tenant.Has(Permissions.MarketingPublish))
        {
            throw Denied();
        }

        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        string slug;
        await using (var read = unitOfWork.Command("SELECT slug FROM organizations.organizations WHERE id = $1", tenant.OrganizationId))
        {
            slug = (string)(await read.ExecuteScalarAsync(cancellationToken))!;
        }

        var id = Guid.CreateVersion7();
        DateTimeOffset createdAt = default;
        string code = string.Empty;
        for (var attempt = 0; attempt < 5; attempt++)
        {
            code = NewCode();
            await using var savepoint = unitOfWork.Command("SAVEPOINT link_code");
            await savepoint.ExecuteNonQueryAsync(cancellationToken);
            try
            {
                await using var insert = unitOfWork.Command(
                    """
                    INSERT INTO marketing.links (organization_id, id, code, channel, template, target_kind, created_by, created_at)
                    VALUES ($1, $2, $3, $4, $5, $6, $7, now())
                    RETURNING created_at
                    """,
                    tenant.OrganizationId, id, code, channel, template, kind, tenant.MembershipId);
                await using var inserted = await insert.ExecuteReaderAsync(cancellationToken);
                await inserted.ReadAsync(cancellationToken);
                createdAt = inserted.GetFieldValue<DateTimeOffset>(0);
                break;
            }
            catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.UniqueViolation && attempt < 4)
            {
                // Another link already has this code in the studio: try a new one.
                await using var rollback = unitOfWork.Command("ROLLBACK TO SAVEPOINT link_code");
                await rollback.ExecuteNonQueryAsync(cancellationToken);
            }
        }

        // The channel and template only (docs/37 section 5); the code is not secret but says nothing either.
        await AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(tenant.OrganizationId, "user", tenant.UserAccountId, "marketing.link.created", "marketing_link", id, tenant.CorrelationId, new { channel, template, target = kind }),
            cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return new MarketingLinkView(id, code, channel, template, null, slug, createdAt, kind);
    }

    public static readonly IReadOnlyList<string> TargetKinds = ["schedule", "prices"];

    /// <summary>SL-1: the page or the prices, neither with an id; nothing means the page.</summary>
    private static string Target(NewMarketingLink link)
    {
        if (link.SessionId is not null || link.TargetId is not null || (link.TargetKind is { } kind && !TargetKinds.Contains(kind)))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "target.invalid", "Choose where the link leads.", "target");
        }

        return link.TargetKind ?? "schedule";
    }

    public async Task<SourceReportView> ReportAsync(TenantContext tenant, int days, CancellationToken cancellationToken)
    {
        if (days is not (7 or 30))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "days.invalid", "Choose 7 or 30 days.", "days");
        }

        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        await using var read = unitOfWork.Command(
            """
            WITH since AS (SELECT now() - make_interval(days => $2) AS at),
            members AS (
                SELECT m.source_link_id AS link, count(*) AS n
                FROM organizations.memberships m, since
                WHERE m.organization_id = $1 AND m.source_link_id IS NOT NULL AND m.created_at >= since.at
                GROUP BY 1
            )
            SELECT l.id, l.code, l.channel, l.template, l.created_at, coalesce(m.n, 0), l.target_kind
            FROM marketing.links l
            LEFT JOIN members m ON m.link = l.id
            WHERE l.organization_id = $1 AND (m.n IS NOT NULL OR l.created_at >= (SELECT at FROM since))
            ORDER BY coalesce(m.n, 0) DESC, l.created_at DESC
            LIMIT 200
            """,
            tenant.OrganizationId, days);
        var links = new List<LinkSourceView>();
        await using (var reader = await read.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                string? template = reader.IsDBNull(3) ? null : reader.GetString(3);
                links.Add(new LinkSourceView(
                    reader.GetGuid(0),
                    reader.GetString(1),
                    reader.GetString(2),
                    template,
                    null,
                    reader.GetFieldValue<DateTimeOffset>(4),
                    new SourceCountsView((int)reader.GetInt64(5), 0, 0),
                    reader.GetString(6)));
            }
        }

        var channels = links
            .GroupBy(l => l.Channel)
            .Select(g => new ChannelSourceView(g.Key, new SourceCountsView(g.Sum(l => l.Counts.Members), g.Sum(l => l.Counts.Bookings), g.Sum(l => l.Counts.Attended))))
            .OrderByDescending(c => c.Counts.Members + c.Counts.Bookings)
            .ThenBy(c => c.Channel, StringComparer.Ordinal)
            .ToList();
        var targets = links
            .GroupBy(l => l.TargetKind)
            .Select(g => new TargetSourceView(g.Key, new SourceCountsView(g.Sum(l => l.Counts.Members), g.Sum(l => l.Counts.Bookings), g.Sum(l => l.Counts.Attended))))
            .OrderByDescending(t => t.Counts.Members + t.Counts.Bookings)
            .ThenBy(t => t.Kind, StringComparer.Ordinal)
            .ToList();
        return new SourceReportView(days, channels, links, targets);
    }

    internal static string NewCode()
    {
        Span<char> code = stackalloc char[CodeLength];
        for (var i = 0; i < CodeLength; i++)
        {
            code[i] = Alphabet[RandomNumberGenerator.GetInt32(Alphabet.Length)];
        }

        return new string(code);
    }

    private static DomainRuleViolationException Denied() =>
        new(ViolationKind.Forbidden, "permission.denied", "You can't make the studio's links.");

    [GeneratedRegex("^[a-z_]{1,32}$")]
    private static partial Regex TemplatePattern();

    private Task<UnitOfWork> BeginAsync(TenantContext tenant, CancellationToken cancellationToken) =>
        UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, tenant.UserAccountId, tenant.OrganizationId, cancellationToken);
}
