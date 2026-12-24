using Npgsql;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Tenancy;

namespace ProMarket.Platform.Modules.Marketing;

/// <summary>The member's own referral link (null until made) and the name of the studio's bring-a-friend reward.</summary>
public sealed record MyShareLinkView(MarketingLinkView? Link, string? RewardProductName);

/// <summary>
/// The member's own side of stage B (docs/37 section 8.5): their own share links (one per channel, reused). Nothing
/// here shows another member.
/// </summary>
public interface IMemberMarketingService
{
    /// <summary>
    /// The member's own link per channel (and class, for a card), made on first use. <paramref name="showName"/> switches
    /// whether the invite shows their first name (SL-8, default on); left out, it stays as it was.
    /// </summary>
    Task<MarketingLinkView> ShareLinkAsync(TenantContext tenant, string? channel, Guid? sessionId, CancellationToken cancellationToken, bool? showName = null);

    /// <summary>
    /// What the referral card shows, without making anything (board #530, K2): the member's own referral link if they
    /// made one, and the reward the public link lookup names for it.
    /// </summary>
    Task<MyShareLinkView> ReadShareLinkAsync(TenantContext tenant, string? channel, CancellationToken cancellationToken);
}

public sealed class MemberMarketingService(IDataSourceProvider dataSources) : IMemberMarketingService
{
    public async Task<MarketingLinkView> ShareLinkAsync(TenantContext tenant, string? channel, Guid? sessionId, CancellationToken cancellationToken, bool? showName = null)
    {
        if (channel is not ("member_card" or "referral"))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "channel.invalid", "A member shares a card or a referral.", "channel");
        }

        var session = channel == "member_card" ? sessionId : null;
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        if (session is { } id)
        {
            await using var exists = unitOfWork.Command("SELECT 1 FROM scheduling.sessions WHERE organization_id = $1 AND id = $2", tenant.OrganizationId, id);
            if (await exists.ExecuteScalarAsync(cancellationToken) is null)
            {
                throw new DomainRuleViolationException(ViolationKind.NotFound, "session.not_found", "Class not found.");
            }
        }

        string slug;
        await using (var read = unitOfWork.Command("SELECT slug FROM organizations.organizations WHERE id = $1", tenant.OrganizationId))
        {
            slug = (string)(await read.ExecuteScalarAsync(cancellationToken))!;
        }

        await using (var find = unitOfWork.Command(
            """
            SELECT id, code, created_at, show_name FROM marketing.links
            WHERE organization_id = $1 AND created_by = $2 AND channel = $3 AND session_id IS NOT DISTINCT FROM $4
            ORDER BY created_at LIMIT 1
            """,
            tenant.OrganizationId, tenant.MembershipId, channel, session))
        {
            find.Parameters[3].NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Uuid;
            await using var reader = await find.ExecuteReaderAsync(cancellationToken);
            if (await reader.ReadAsync(cancellationToken))
            {
                var existing = new MarketingLinkView(reader.GetGuid(0), reader.GetString(1), channel, null, session, slug, reader.GetFieldValue<DateTimeOffset>(2), Kind(session), session, reader.GetBoolean(3));
                await reader.DisposeAsync();
                if (showName is not { } wanted || wanted == existing.ShowName)
                {
                    return existing;
                }

                // Only the member's own link (created_by): the app role may update show_name on any link of the studio.
                await using var update = unitOfWork.Command(
                    "UPDATE marketing.links SET show_name = $4 WHERE organization_id = $1 AND id = $2 AND created_by = $3",
                    tenant.OrganizationId, existing.Id, tenant.MembershipId, wanted);
                await update.ExecuteNonQueryAsync(cancellationToken);
                await unitOfWork.CommitAsync(cancellationToken);
                return existing with { ShowName = wanted };
            }
        }

        const int Attempts = 5;
        for (var attempt = 0; attempt < Attempts; attempt++)
        {
            var linkId = Guid.CreateVersion7();
            var code = MarketingLinkService.NewCode();
            await using var savepoint = unitOfWork.Command("SAVEPOINT member_link");
            await savepoint.ExecuteNonQueryAsync(cancellationToken);
            try
            {
                await using var insert = unitOfWork.Command(
                    "INSERT INTO marketing.links (organization_id, id, code, channel, session_id, target_kind, target_id, show_name, created_by, created_at) VALUES ($1, $2, $3, $4, $5, CASE WHEN $5::uuid IS NULL THEN 'schedule' ELSE 'session' END, $5, $7, $6, now()) RETURNING created_at",
                    tenant.OrganizationId, linkId, code, channel, session, tenant.MembershipId, showName ?? true);
                insert.Parameters[4].NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Uuid;
                DateTimeOffset createdAt;
                await using (var inserted = await insert.ExecuteReaderAsync(cancellationToken))
                {
                    await inserted.ReadAsync(cancellationToken);
                    createdAt = inserted.GetFieldValue<DateTimeOffset>(0);
                }

                await unitOfWork.CommitAsync(cancellationToken);
                return new MarketingLinkView(linkId, code, channel, null, session, slug, createdAt, Kind(session), session, showName ?? true);
            }
            catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.UniqueViolation && attempt < Attempts - 1)
            {
                await using var rollback = unitOfWork.Command("ROLLBACK TO SAVEPOINT member_link");
                await rollback.ExecuteNonQueryAsync(cancellationToken);
            }
        }

        throw new InvalidOperationException("No free link code after several tries.");
    }

    public async Task<MyShareLinkView> ReadShareLinkAsync(TenantContext tenant, string? channel, CancellationToken cancellationToken)
    {
        if (channel is not "referral")
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "channel.invalid", "Only a referral link can be read here.", "channel");
        }

        // RLS limits rows to the studio, not to the caller, so created_by keeps it to the member's own link. The reward
        // follows the public link lookup (R-1): an active product the studio picked, while its public page is on.
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        await using var read = unitOfWork.Command(
            """
            SELECT o.slug, l.id, l.code, l.created_at, l.show_name, pr.name
            FROM organizations.organizations o
            LEFT JOIN LATERAL (
                SELECT id, code, created_at, show_name FROM marketing.links
                WHERE organization_id = o.id AND created_by = $2 AND channel = 'referral' AND session_id IS NULL
                ORDER BY created_at LIMIT 1) l ON true
            LEFT JOIN organizations.public_pages pp ON pp.organization_id = o.id AND pp.enabled
            LEFT JOIN scheduling.pass_products pr ON pr.organization_id = pp.organization_id AND pr.id = pp.referral_reward_product_id AND pr.status = 'active'
            WHERE o.id = $1
            """,
            tenant.OrganizationId, tenant.MembershipId);
        await using var reader = await read.ExecuteReaderAsync(cancellationToken);
        await reader.ReadAsync(cancellationToken);
        var link = reader.IsDBNull(1)
            ? null
            : new MarketingLinkView(reader.GetGuid(1), reader.GetString(2), "referral", null, null, reader.GetString(0), reader.GetFieldValue<DateTimeOffset>(3), Kind(null), null, reader.GetBoolean(4));
        return new MyShareLinkView(link, reader.IsDBNull(5) ? null : reader.GetString(5));
    }

    private Task<UnitOfWork> BeginAsync(TenantContext tenant, CancellationToken cancellationToken) =>
        UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, tenant.UserAccountId, tenant.OrganizationId, cancellationToken);

    private static string Kind(Guid? session) => session is null ? "schedule" : "session";
}
