using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Organizations.Application;
using ProMarket.Platform.Modules.Organizations.Infrastructure;

namespace ProMarket.Platform.Modules.Marketing;

/// <summary>The join's result: the membership, and whether this join made it.</summary>
public sealed record PublicJoinResult(AccountMembership Membership, bool Created);

/// <summary>What the visitor brought along with joining: the code of the link they came from, if any.</summary>
public sealed record PublicJoinRequestView(string? SourceCode);

/// <summary>
/// Open join from a studio's public page (docs/37 section 4.3, M-8, M-9, MK3): a signed-in person with a verified
/// email becomes an active client of a studio whose public page and open join are on, without a code. The first touch
/// is kept on the membership. Joining again returns the same membership.
/// </summary>
public interface IPublicJoinService
{
    Task<PublicJoinResult> JoinAsync(AccountSnapshot caller, PublicStudio studio, PublicJoinRequestView request, string correlationId, CancellationToken cancellationToken);
}

public sealed class PublicJoinService(IDataSourceProvider dataSources, IAttemptLimiter limiter) : IPublicJoinService
{
    public async Task<PublicJoinResult> JoinAsync(AccountSnapshot caller, PublicStudio studio, PublicJoinRequestView request, string correlationId, CancellationToken cancellationToken)
    {
        await limiter.CheckAsync(caller.UserAccountId, cancellationToken);
        if (!caller.EmailVerified)
        {
            throw new DomainRuleViolationException(ViolationKind.Forbidden, "account.email_not_verified", "Verify your email first.");
        }

        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, caller.UserAccountId, studio.Id, cancellationToken);
        await using (var page = unitOfWork.Command(
            "SELECT enabled AND open_join FROM organizations.public_pages WHERE organization_id = $1",
            studio.Id))
        {
            if (await page.ExecuteScalarAsync(cancellationToken) is not true)
            {
                throw new DomainRuleViolationException(ViolationKind.Forbidden, "join.closed", "This studio takes new members through its join link only.");
            }
        }

        var (membership, created) = await MembershipQueries.JoinAsync(unitOfWork, studio.Id, caller.UserAccountId, MembershipRole.Client, cancellationToken);
        if (created)
        {
            var link = await SourceLinks.FindAsync(unitOfWork, studio.Id, request.SourceCode, cancellationToken);
            if (link is { } first)
            {
                await using var mark = unitOfWork.Command(
                    "UPDATE organizations.memberships SET source_link_id = $3 WHERE organization_id = $1 AND id = $2 AND source_link_id IS NULL",
                    studio.Id, membership.MembershipId, first);
                await mark.ExecuteNonQueryAsync(cancellationToken);
            }

            await MembershipQueries.AuditAsync(unitOfWork, studio.Id, caller.UserAccountId, "membership.joined_via_public_page", "membership", membership.MembershipId, correlationId,
                new { role = "client", sourced = link is not null }, cancellationToken);
        }

        await unitOfWork.CommitAsync(cancellationToken);
        return new PublicJoinResult(membership, created);
    }
}
