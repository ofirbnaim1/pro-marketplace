using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Organizations.Application;

namespace ProMarket.Platform.Modules.Marketing;

/// <summary>
/// A public studio's page (docs/37 section 4.2): its face and whether anyone may join. The intro offer was a pass product
/// and went with the scheduling module (docs/57 SR-6): its fields are always empty until the contract drops them.
/// </summary>
public sealed record PublicStudioView(
    PublicStudio Studio,
    Guid? CoverMediaId,
    string TimeZone,
    string? IntroProductName,
    int? IntroPriceAgorot,
    bool HasIntroOffer,
    bool OpenJoin);

/// <summary>
/// Where a public link leads (SL-1), the inviter's first name for a member's own link while she shows it (SL-8), and the
/// studio's bring-a-friend reward on a member's referral link (R-1, M-17).
/// </summary>
public sealed record PublicLinkView(string TargetKind, Guid? TargetId, string? InviterFirstName, string? RewardProductName = null);

/// <summary>
/// The public read model of docs/37 section 4.2 (MK2). It selects only the studio's face and where its links lead:
/// no roster, person or contact column is ever read here (a test asserts the JSON keys). Every query runs as
/// the app role inside the studio (RLS), with no user. A studio whose public page is off is not found.
/// </summary>
public interface IPublicStudioReads
{
    Task<PublicStudioView> GetStudioAsync(PublicStudio studio, CancellationToken cancellationToken);

    /// <summary>The handle for a member's card (M-15), only while the public page, where it is set, is on; else null.</summary>
    Task<string?> GetInstagramHandleAsync(PublicStudio studio, CancellationToken cancellationToken);

    /// <summary>SL-1, SL-8: one of the studio's links by its code; 404 `link.not_found` otherwise.</summary>
    Task<PublicLinkView> GetLinkAsync(PublicStudio studio, string code, CancellationToken cancellationToken);
}

public sealed class PublicStudioReads(IDataSourceProvider dataSources) : IPublicStudioReads
{
    public async Task<PublicStudioView> GetStudioAsync(PublicStudio studio, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await BeginAsync(studio, cancellationToken);
        await using var read = unitOfWork.Command(
            """
            SELECT pp.enabled, pp.open_join, o.cover_media_id, o.time_zone
            FROM organizations.organizations o
            LEFT JOIN organizations.public_pages pp ON pp.organization_id = o.id
            WHERE o.id = $1
            """,
            studio.Id);
        await using var reader = await read.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken) || reader.IsDBNull(0) || !reader.GetBoolean(0))
        {
            throw NotFound();
        }

        Guid? cover = reader.IsDBNull(2) ? null : reader.GetGuid(2);
        return new PublicStudioView(studio, cover, reader.GetString(3), null, null, false, reader.GetBoolean(1));
    }

    public async Task<string?> GetInstagramHandleAsync(PublicStudio studio, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await BeginAsync(studio, cancellationToken);
        await using var read = unitOfWork.Command(
            "SELECT instagram_handle FROM organizations.public_pages WHERE organization_id = $1 AND enabled",
            studio.Id);
        return await read.ExecuteScalarAsync(cancellationToken) as string;
    }

    public async Task<PublicLinkView> GetLinkAsync(PublicStudio studio, string code, CancellationToken cancellationToken)
    {
        var notFound = new DomainRuleViolationException(ViolationKind.NotFound, "link.not_found", "This link doesn't lead anywhere.");
        if (!SourceLinks.CodePattern().IsMatch(code))
        {
            throw notFound;
        }

        await using var unitOfWork = await BeginAsync(studio, cancellationToken);
        var (enabled, _) = await PageAsync(unitOfWork, studio, cancellationToken);
        if (!enabled)
        {
            throw NotFound();
        }

        // The inviter's first name only: the first word of the name the studio holds for her, never a surname, and only
        // on a member's own link while "להציג את השם שלי" is on (SL-8). A name the studio made from her email (she never
        // typed one) is the start of her address, not a name, so it is never shown (#445, [O]'s O1 request).
        // The bring-a-friend reward (R-1) was a pass product and went with the scheduling module (docs/57 SR-6).
        await using var read = unitOfWork.Command(
            """
            SELECT l.target_kind,
                   CASE WHEN l.channel IN ('member_card', 'referral') AND l.show_name
                         AND NOT EXISTS (
                             SELECT 1 FROM people.contact_points c
                             WHERE c.organization_id = p.organization_id AND c.person_id = p.id AND c.type = 'email'
                               AND lower(split_part(c.value, '@', 1)) = lower(btrim(p.display_name)))
                        THEN nullif(split_part(btrim(p.display_name), ' ', 1), '') END
            FROM marketing.links l
            LEFT JOIN people.people p ON p.organization_id = l.organization_id AND p.membership_id = l.created_by AND p.status = 'active'
            WHERE l.organization_id = $1 AND l.code = $2
            """,
            studio.Id, code);
        await using var reader = await read.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
        {
            throw notFound;
        }

        string? inviter = reader.IsDBNull(1) ? null : reader.GetString(1);
        return new PublicLinkView(reader.GetString(0), null, inviter);
    }

    private static async Task<(bool Enabled, string TimeZone)> PageAsync(UnitOfWork unitOfWork, PublicStudio studio, CancellationToken cancellationToken)
    {
        await using var read = unitOfWork.Command(
            "SELECT coalesce(pp.enabled, false), o.time_zone FROM organizations.organizations o LEFT JOIN organizations.public_pages pp ON pp.organization_id = o.id WHERE o.id = $1",
            studio.Id);
        await using var reader = await read.ExecuteReaderAsync(cancellationToken);
        return await reader.ReadAsync(cancellationToken) ? (reader.GetBoolean(0), reader.GetString(1)) : (false, "Asia/Jerusalem");
    }

    private static DomainRuleViolationException NotFound() =>
        new(ViolationKind.NotFound, "studio.not_found", "There is no such studio.");

    private Task<UnitOfWork> BeginAsync(PublicStudio studio, CancellationToken cancellationToken) =>
        UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, null, studio.Id, cancellationToken);
}
