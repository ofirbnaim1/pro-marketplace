using System.Text.Json;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Audit;

namespace ProMarket.Platform.Modules.Privacy.Application;

/// <summary>
/// The version of the terms of use and the privacy policy people accept (task LEGAL-1): `docs/legal/terms-version.json`,
/// embedded in the build. `Version` and `EffectiveDate` are set by a person when a text changes; `ContentHash` is the
/// SHA-256 of both Hebrew texts, written by `pnpm --filter @promarket/legal generate` (a test keeps it in step).
/// </summary>
public sealed record TermsVersion(string Version, string EffectiveDate, string ContentHash)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public static TermsVersion Current { get; } = Load();

    private static TermsVersion Load()
    {
        using var stream = typeof(TermsVersion).Assembly.GetManifestResourceStream("ProMarket.Platform.Legal.terms-version.json")
            ?? throw new InvalidOperationException("docs/legal/terms-version.json is not embedded in the build.");
        var version = JsonSerializer.Deserialize<TermsVersion>(stream, JsonOptions)
            ?? throw new InvalidOperationException("docs/legal/terms-version.json is empty.");
        return version;
    }
}

/// <summary>
/// Where the person ticked the box: `client_web` (the customer app) or `console` (the business console). Why: `sign_up`
/// for the first acceptance, `new_version` when the text changed after an earlier acceptance.
/// </summary>
public sealed record TermsStatusView(TermsVersion Current, bool Accepted, string? AcceptedVersion, DateTimeOffset? AcceptedAt);

/// <summary>
/// Acceptance of the terms and the privacy policy per account (docs/legal/README.md, privacy policy 5.5): which version,
/// its content hash, when, from which app, and why. Never an IP address or a device. One row per account and version.
/// </summary>
public interface ITermsAcceptanceService
{
    Task<TermsStatusView> GetAsync(AccountSnapshot account, CancellationToken cancellationToken);

    /// <summary>
    /// Records that the account accepted <paramref name="version"/> (400 `terms.version_required`, 409 `terms.version_outdated`
    /// when it is not the current one, 400 `terms.app_invalid`). Accepting a version again changes nothing.
    /// </summary>
    Task<TermsStatusView> AcceptAsync(AccountSnapshot account, string? version, string? app, string correlationId, CancellationToken cancellationToken);
}

public sealed class TermsAcceptanceService(IDataSourceProvider dataSources, TimeProvider? clock = null) : ITermsAcceptanceService
{
    private static readonly string[] Apps = ["client_web", "console"];

    public async Task<TermsStatusView> GetAsync(AccountSnapshot account, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, account.UserAccountId, null, cancellationToken);
        return await ReadAsync(unitOfWork, account.UserAccountId, cancellationToken);
    }

    public async Task<TermsStatusView> AcceptAsync(AccountSnapshot account, string? version, string? app, string correlationId, CancellationToken cancellationToken)
    {
        var current = TermsVersion.Current;
        if (string.IsNullOrWhiteSpace(version))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "terms.version_required", "Say which version of the terms was accepted.", "version");
        }

        if (app is null || !Apps.Contains(app, StringComparer.Ordinal))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "terms.app_invalid", "Use client_web or console.", "app");
        }

        if (!string.Equals(version, current.Version, StringComparison.Ordinal))
        {
            throw new DomainRuleViolationException(ViolationKind.Conflict, "terms.version_outdated", "The terms were updated. Reload the page and read the current version.", "version");
        }

        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, account.UserAccountId, null, cancellationToken);
        var before = await ReadAsync(unitOfWork, account.UserAccountId, cancellationToken);
        if (!before.Accepted)
        {
            var reason = before.AcceptedVersion is null ? "sign_up" : "new_version";
            var now = (clock ?? TimeProvider.System).GetUtcNow();
            await using (var insert = unitOfWork.Command(
                """
                INSERT INTO identity.terms_acceptances (id, user_account_id, version, content_hash, app, reason, accepted_at)
                VALUES ($1, $2, $3, $4, $5, $6, $7)
                ON CONFLICT (user_account_id, version) WHERE user_account_id IS NOT NULL DO NOTHING
                """,
                Guid.CreateVersion7(), account.UserAccountId, current.Version, current.ContentHash, app, reason, now))
            {
                await insert.ExecuteNonQueryAsync(cancellationToken);
            }

            await AuditWriter.WriteAsync(
                unitOfWork,
                new AuditEvent(null, "user", account.UserAccountId, "terms.accepted", "user_account", account.UserAccountId, correlationId, new { version = current.Version, app, reason }),
                cancellationToken);
        }

        var view = await ReadAsync(unitOfWork, account.UserAccountId, cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return view;
    }

    private static async Task<TermsStatusView> ReadAsync(UnitOfWork unitOfWork, Guid accountId, CancellationToken cancellationToken)
    {
        var current = TermsVersion.Current;
        await using var command = unitOfWork.Command(
            "SELECT version, accepted_at FROM identity.terms_acceptances WHERE user_account_id = $1 ORDER BY accepted_at DESC, id DESC LIMIT 1",
            accountId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
        {
            return new TermsStatusView(current, false, null, null);
        }

        var version = reader.GetString(0);
        var at = await reader.GetFieldValueAsync<DateTimeOffset>(1, cancellationToken);
        // The newest acceptance may be of an older version: the current one is accepted only when its own row exists.
        if (string.Equals(version, current.Version, StringComparison.Ordinal))
        {
            return new TermsStatusView(current, true, version, at);
        }

        return new TermsStatusView(current, false, version, at);
    }
}
