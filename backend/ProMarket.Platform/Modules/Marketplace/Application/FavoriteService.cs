using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;

namespace ProMarket.Platform.Modules.Marketplace.Application;

/// <summary>
/// A signed-in customer's saved businesses (task FAV-1, docs/52 section 7). An account-level list: one row per
/// (account, business), read and written as the account (row-level security on `app.user_account_id`), part of the
/// customer's export and gone with the account. Saving needs a published business; removing works for any slug the
/// account has saved, even after the business left the directory.
/// </summary>
public interface IFavoriteService
{
    /// <summary>At most this many saved businesses per account.</summary>
    public const int MaxFavorites = 200;

    /// <summary>The saved businesses' slugs, newest first (the hearts on cards and pages).</summary>
    Task<IReadOnlyList<string>> SlugsAsync(Guid accountId, CancellationToken cancellationToken);

    /// <summary>The saved businesses that are still listed, newest saved first, as directory cards.</summary>
    Task<IReadOnlyList<DirectoryEntryView>> ListAsync(Guid accountId, CancellationToken cancellationToken);

    /// <summary>Saves a published business; saving it again changes nothing. 404 `business.not_found` for an unknown or unpublished slug.</summary>
    Task AddAsync(Guid accountId, string slug, CancellationToken cancellationToken);

    /// <summary>Removes a saved business; nothing to remove is fine.</summary>
    Task RemoveAsync(Guid accountId, string slug, CancellationToken cancellationToken);
}

public sealed class FavoriteService(IDataSourceProvider dataSources, IPublicDirectory directory, TimeProvider clock) : IFavoriteService
{
    public async Task<IReadOnlyList<string>> SlugsAsync(Guid accountId, CancellationToken cancellationToken) =>
        [.. (await ReadAsync(accountId, cancellationToken)).Select(f => f.Slug)];

    public async Task<IReadOnlyList<DirectoryEntryView>> ListAsync(Guid accountId, CancellationToken cancellationToken) =>
        await directory.EntriesAsync([.. (await ReadAsync(accountId, cancellationToken)).Select(f => f.OrganizationId)], cancellationToken);

    public async Task AddAsync(Guid accountId, string slug, CancellationToken cancellationToken)
    {
        // The slug is resolved as the platform role (no tenant is known), the row is written as the account.
        Guid organizationId;
        await using (var platform = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken))
        {
            organizationId = (await PublicBusinessPages.FindPublishedAsync(platform, slug, cancellationToken))?.Id
                ?? throw new DomainRuleViolationException(ViolationKind.NotFound, "business.not_found", "There is no such business page.");
        }

        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, accountId, null, cancellationToken);
        await using (var count = unitOfWork.Command("SELECT count(*) FROM marketplace.favorites WHERE user_account_id = $1 AND organization_id <> $2", accountId, organizationId))
        {
            if ((long)(await count.ExecuteScalarAsync(cancellationToken))! >= IFavoriteService.MaxFavorites)
            {
                throw new DomainRuleViolationException(ViolationKind.Validation, "favorites.too_many", $"You can save up to {IFavoriteService.MaxFavorites} businesses. Remove one first.");
            }
        }

        await using (var insert = unitOfWork.Command(
            "INSERT INTO marketplace.favorites (user_account_id, organization_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
            accountId,
            organizationId,
            clock.GetUtcNow()))
        {
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }

        await unitOfWork.CommitAsync(cancellationToken);
    }

    public async Task RemoveAsync(Guid accountId, string slug, CancellationToken cancellationToken)
    {
        Guid? organizationId = null;
        await using (var platform = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken))
        await using (var find = platform.Command("SELECT id FROM organizations.organizations WHERE slug = $1", slug))
        {
            if (await find.ExecuteScalarAsync(cancellationToken) is Guid id)
            {
                organizationId = id;
            }
        }

        if (organizationId is null)
        {
            return;
        }

        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, accountId, null, cancellationToken);
        await using (var delete = unitOfWork.Command(
            "DELETE FROM marketplace.favorites WHERE user_account_id = $1 AND organization_id = $2",
            accountId,
            organizationId))
        {
            await delete.ExecuteNonQueryAsync(cancellationToken);
        }

        await unitOfWork.CommitAsync(cancellationToken);
    }

    /// <summary>The account's saved businesses newest first; the slugs are read as the platform role (a customer sees no other tenant's organization row).</summary>
    private async Task<List<(Guid OrganizationId, string Slug)>> ReadAsync(Guid accountId, CancellationToken cancellationToken)
    {
        var ids = new List<Guid>();
        await using (var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, accountId, null, cancellationToken))
        await using (var read = unitOfWork.Command(
            "SELECT organization_id FROM marketplace.favorites WHERE user_account_id = $1 ORDER BY created_at DESC, organization_id",
            accountId))
        await using (var reader = await read.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                ids.Add(reader.GetGuid(0));
            }
        }

        if (ids.Count == 0)
        {
            return [];
        }

        var slugs = new Dictionary<Guid, string>();
        await using (var platform = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken))
        await using (var read = platform.Command("SELECT id, slug FROM organizations.organizations WHERE id = ANY($1::uuid[])", ids.ToArray()))
        await using (var reader = await read.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                slugs[reader.GetGuid(0)] = reader.GetString(1);
            }
        }

        return [.. ids.Where(slugs.ContainsKey).Select(id => (id, slugs[id]))];
    }
}
