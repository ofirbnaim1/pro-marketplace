using System.Text.RegularExpressions;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Audit;

namespace ProMarket.Platform.Modules.Marketing;

/// <summary>
/// The studio's public page settings; version 0 while nothing was saved (the defaults: off, open join on). The intro
/// offer, the bring-a-friend reward, the listed products and the weekly story time went with the scheduling module
/// (docs/57 SR-6): they read as empty until the contract drops them in SR-7.
/// </summary>
public sealed record PublicPageView(
    bool Enabled,
    bool OpenJoin,
    Guid? IntroProductId,
    string? SuggestWeeklyAt,
    long Version,
    string? InstagramHandle = null,
    Guid? ReferralRewardProductId = null,
    IReadOnlyList<ListedProduct>? ListedProducts = null)
{
    /// <summary>The products on the prices page, in their public order (SL-4, SL-5); empty when none.</summary>
    public IReadOnlyList<ListedProduct> Listed => ListedProducts ?? [];
}

/// <summary>A product the studio lists publicly (SL-4, SL-5): an offer when `NewcomersOnly`, until its last day.</summary>
public sealed record ListedProduct(Guid ProductId, bool NewcomersOnly, DateOnly? PublicUntil, string? Blurb);

/// <summary>
/// A PUT of the public page. `enabled` and `openJoin` are required; every other field is kept when it isn't sent
/// (null here) and cleared when it is sent as null (a <see cref="Sent{T}"/> holding null), so a form that doesn't know a
/// field never erases it (#396 review).
/// </summary>
public sealed record PublicPageChanges(
    bool? Enabled,
    bool? OpenJoin,
    Sent<Guid?>? IntroProductId = null,
    Sent<string?>? SuggestWeeklyAt = null,
    Sent<string?>? InstagramHandle = null,
    Sent<Guid?>? ReferralRewardProductId = null,
    IReadOnlyList<ListedProduct>? ListedProducts = null);

/// <summary>A field the request did send, null included.</summary>
public readonly record struct Sent<T>(T Value);

/// <summary>
/// The studio's public page (docs/37 sections 4.4 and 5, M-7, M-8, M-15): whether strangers see it, whether they may join
/// without a code, and its Instagram handle. Staff read it (the console shows the link); `organization.settings.manage`
/// changes it. A product, a list of products or a weekly story time is refused: none exists any more.
/// </summary>
public interface IPublicPageService
{
    Task<PublicPageView> GetAsync(TenantContext tenant, CancellationToken cancellationToken);

    Task<PublicPageView> UpdateAsync(TenantContext tenant, PublicPageChanges changes, long? expectedVersion, CancellationToken cancellationToken);
}

public sealed partial class PublicPageService(IDataSourceProvider dataSources) : IPublicPageService
{
    private static readonly PublicPageView Defaults = new(false, true, null, null, 0);

    public async Task<PublicPageView> GetAsync(TenantContext tenant, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        return await ReadAsync(unitOfWork, tenant.OrganizationId, lockRow: false, cancellationToken) ?? Defaults;
    }

    public async Task<PublicPageView> UpdateAsync(TenantContext tenant, PublicPageChanges changes, long? expectedVersion, CancellationToken cancellationToken)
    {
        if (!tenant.Has(Permissions.OrganizationSettingsManage))
        {
            throw new DomainRuleViolationException(ViolationKind.Forbidden, "permission.denied", "You can't change the studio's public page.");
        }

        var enabled = changes.Enabled ?? throw Required("enabled");
        var openJoin = changes.OpenJoin ?? throw Required("openJoin");
        Removed(changes.IntroProductId?.Value is not null, "introProductId");
        Removed(changes.ReferralRewardProductId?.Value is not null, "referralRewardProductId");
        Removed(!string.IsNullOrWhiteSpace(changes.SuggestWeeklyAt?.Value), "suggestWeeklyAt");
        Removed(changes.ListedProducts is { Count: > 0 }, "listedProducts");
        var handle = changes.InstagramHandle is { } sentHandle ? Handle(sentHandle.Value) : null;
        await using var unitOfWork = await BeginAsync(tenant, cancellationToken);
        var before = await ReadAsync(unitOfWork, tenant.OrganizationId, lockRow: true, cancellationToken) ?? Defaults;
        if (expectedVersion is { } expected && expected != before.Version)
        {
            throw new DomainRuleViolationException(ViolationKind.Conflict, "concurrency.conflict", "Someone changed this in the meantime. Reload and try again.");
        }

        var after = new PublicPageView(
            enabled,
            openJoin,
            null,
            null,
            before.Version + 1,
            changes.InstagramHandle is null ? before.InstagramHandle : handle);
        var fields = new[]
        {
            (after.Enabled != before.Enabled, "enabled"),
            (after.OpenJoin != before.OpenJoin, "openJoin"),
            (after.InstagramHandle != before.InstagramHandle, "instagramHandle")
        }.Where(f => f.Item1).Select(f => f.Item2).ToList();
        if (fields.Count == 0 && before.Version > 0)
        {
            return before;
        }

        await using (var upsert = unitOfWork.Command(
            """
            INSERT INTO organizations.public_pages (organization_id, enabled, open_join, instagram_handle, version, updated_at, updated_by)
            VALUES ($1, $2, $3, $5, 1, now(), $4)
            ON CONFLICT (organization_id) DO UPDATE SET
                enabled = EXCLUDED.enabled, open_join = EXCLUDED.open_join, instagram_handle = EXCLUDED.instagram_handle,
                version = organizations.public_pages.version + 1, updated_at = now(), updated_by = EXCLUDED.updated_by
            """,
            tenant.OrganizationId, after.Enabled, after.OpenJoin, tenant.MembershipId, after.InstagramHandle))
        {
            await upsert.ExecuteNonQueryAsync(cancellationToken);
        }

        // Field names only (docs/37 section 5).
        await AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(tenant.OrganizationId, "user", tenant.UserAccountId, "public_page.updated", "organization", tenant.OrganizationId, tenant.CorrelationId, new { fields }),
            cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return after;
    }

    private static async Task<PublicPageView?> ReadAsync(UnitOfWork unitOfWork, Guid organizationId, bool lockRow, CancellationToken cancellationToken)
    {
        await using var read = unitOfWork.Command(
            $"SELECT enabled, open_join, version, instagram_handle FROM organizations.public_pages WHERE organization_id = $1{(lockRow ? " FOR UPDATE" : "")}",
            organizationId);
        await using var reader = await read.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
        {
            return null;
        }

        string? handle = reader.IsDBNull(3) ? null : reader.GetString(3);
        return new PublicPageView(reader.GetBoolean(0), reader.GetBoolean(1), null, null, reader.GetInt64(2), handle);
    }

    /// <summary>A field of a feature that is gone: sending a value is a 400 `{field}.invalid`, sending null is fine.</summary>
    private static void Removed(bool sent, string field)
    {
        if (sent)
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, $"{field}.invalid", "This setting no longer exists.", field);
        }
    }

    /// <summary>A handle, "@handle" or an instagram.com link become the handle alone (M-15); empty clears it.</summary>
    private static string? Handle(string? value)
    {
        var text = value?.Trim();
        if (string.IsNullOrEmpty(text))
        {
            return null;
        }

        var handle = HandleInLink().Match(text) is { Success: true } link ? link.Groups[1].Value : text.TrimStart('@');
        return HandlePattern().IsMatch(handle)
            ? handle
            : throw new DomainRuleViolationException(ViolationKind.Validation, "instagramHandle.invalid", "Use the studio's Instagram handle.", "instagramHandle");
    }

    [GeneratedRegex("^[A-Za-z0-9._]{1,30}$")]
    private static partial Regex HandlePattern();

    [GeneratedRegex(@"^https?://(?:www\.)?instagram\.com/([A-Za-z0-9._]{1,30})/?", RegexOptions.IgnoreCase)]
    private static partial Regex HandleInLink();

    private static DomainRuleViolationException Required(string field) =>
        new(ViolationKind.Validation, $"{field}.required", $"{field} is required.", field);

    private Task<UnitOfWork> BeginAsync(TenantContext tenant, CancellationToken cancellationToken) =>
        UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, tenant.UserAccountId, tenant.OrganizationId, cancellationToken);
}
