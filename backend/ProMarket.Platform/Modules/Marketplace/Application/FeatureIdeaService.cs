using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Marketplace.Domain;

namespace ProMarket.Platform.Modules.Marketplace.Application;

public sealed record FeatureIdeaSubmission(string? App, string? Kind, string? Title, string? Details);

/// <summary>An idea as its author sees it: what they wrote, where it stands and the team's answer.</summary>
public sealed record FeatureIdeaView(
    Guid Id,
    string App,
    string Kind,
    string Title,
    string? Details,
    string Status,
    string? Response,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

/// <summary>An idea in the operator's list, with who wrote it so the team can follow up.</summary>
public sealed record OperatorFeatureIdeaView(FeatureIdeaView Idea, string? AuthorName, string? AuthorContact);

/// <summary>The operator's list for one status (or all) and how many ideas each status holds.</summary>
public sealed record OperatorFeatureIdeaList(IReadOnlyList<OperatorFeatureIdeaView> Items, IReadOnlyDictionary<string, int> Counts);

/// <summary>
/// Feature ideas (migration 0160): any signed-in account writes ideas for ProMarket from the customer app or the
/// console and sees its own with their status; the operator reads them all and sets a status and an answer. The
/// account's work runs as the application role (row-level security: its own rows only); the operator's as the
/// platform role. Audit keeps who did what, never the idea's text.
/// </summary>
public interface IFeatureIdeaService
{
    Task<FeatureIdeaView> SubmitAsync(AccountSnapshot account, string correlationId, FeatureIdeaSubmission submission, CancellationToken cancellationToken);

    /// <summary>The account's own ideas, newest first.</summary>
    Task<IReadOnlyList<FeatureIdeaView>> ListMineAsync(AccountSnapshot account, CancellationToken cancellationToken);

    /// <summary>Every idea with <paramref name="status"/> (all when null), newest first, and the count per status.</summary>
    Task<OperatorFeatureIdeaList> ListAllAsync(string? status, CancellationToken cancellationToken);

    /// <summary>Sets the status and the answer the author sees; an empty answer removes it.</summary>
    Task<OperatorFeatureIdeaView> UpdateAsync(OperatorContext caller, Guid ideaId, string? status, string? response, CancellationToken cancellationToken);
}

public sealed class FeatureIdeaService(IDataSourceProvider dataSources, TimeProvider? clock = null) : IFeatureIdeaService
{
    /// <summary>The most ideas one list returns: the author's own, or the operator's for one status.</summary>
    public const int ListLimit = 200;

    private const string IdeaColumns = "i.id, i.app, i.kind, i.title, i.details, i.status, i.response, i.created_at, i.updated_at";

    private readonly TimeProvider time = clock ?? TimeProvider.System;

    public async Task<FeatureIdeaView> SubmitAsync(AccountSnapshot account, string correlationId, FeatureIdeaSubmission submission, CancellationToken cancellationToken)
    {
        var app = FeatureIdeaRules.App(submission.App);
        var kind = FeatureIdeaRules.Kind(submission.Kind);
        var title = FeatureIdeaRules.Title(submission.Title);
        var details = FeatureIdeaRules.Details(submission.Details);
        var id = Guid.CreateVersion7();
        var now = time.GetUtcNow();

        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, account.UserAccountId, null, cancellationToken);
        await using (var insert = unitOfWork.Command(
            """
            INSERT INTO marketplace.feature_ideas (id, user_account_id, app, kind, title, details, status, created_at, updated_at)
            VALUES ($1, $2, $3, $4, $5, $6, 'new', $7, $7)
            """,
            id,
            account.UserAccountId,
            app,
            kind,
            title,
            details,
            now))
        {
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }

        await AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(null, "user", account.UserAccountId, "feature_idea.created", "feature_idea", id, correlationId, new { app, kind }),
            cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return new FeatureIdeaView(id, app, kind, title, details, "new", null, now, now);
    }

    public async Task<IReadOnlyList<FeatureIdeaView>> ListMineAsync(AccountSnapshot account, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, account.UserAccountId, null, cancellationToken);
        var ideas = new List<FeatureIdeaView>();
        await using var command = unitOfWork.Command(
            $"SELECT {IdeaColumns} FROM marketplace.feature_ideas i WHERE i.user_account_id = $1 ORDER BY i.created_at DESC, i.id DESC LIMIT {ListLimit}",
            account.UserAccountId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
        {
            ideas.Add(ReadIdea(reader));
        }

        return ideas;
    }

    public async Task<OperatorFeatureIdeaList> ListAllAsync(string? status, CancellationToken cancellationToken)
    {
        var filter = FeatureIdeaRules.StatusFilter(status);
        await using var unitOfWork = await BeginPlatformAsync(cancellationToken);
        var items = await ReadOperatorAsync(unitOfWork, filter, null, cancellationToken);

        var counts = FeatureIdeaRules.Statuses.ToDictionary(s => s, _ => 0, StringComparer.Ordinal);
        await using (var command = unitOfWork.Command("SELECT status, count(*)::int FROM marketplace.feature_ideas GROUP BY status"))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                counts[reader.GetString(0)] = reader.GetInt32(1);
            }
        }

        return new OperatorFeatureIdeaList(items, counts);
    }

    public async Task<OperatorFeatureIdeaView> UpdateAsync(OperatorContext caller, Guid ideaId, string? status, string? response, CancellationToken cancellationToken)
    {
        var after = FeatureIdeaRules.Status(status);
        var answer = FeatureIdeaRules.Response(response);

        await using var unitOfWork = await BeginPlatformAsync(cancellationToken);
        string before;
        bool hadResponse;
        await using (var read = unitOfWork.Command("SELECT status, response IS NOT NULL FROM marketplace.feature_ideas WHERE id = $1 FOR UPDATE", ideaId))
        await using (var reader = await read.ExecuteReaderAsync(cancellationToken))
        {
            if (!await reader.ReadAsync(cancellationToken))
            {
                throw new DomainRuleViolationException(ViolationKind.NotFound, "feature_idea.not_found", "Idea not found.");
            }

            before = reader.GetString(0);
            hadResponse = reader.GetBoolean(1);
        }

        await using (var update = unitOfWork.Command(
            "UPDATE marketplace.feature_ideas SET status = $2, response = $3, responded_by = $4, updated_at = $5 WHERE id = $1",
            ideaId,
            after,
            answer,
            answer is null ? null : caller.OperatorId,
            time.GetUtcNow()))
        {
            await update.ExecuteNonQueryAsync(cancellationToken);
        }

        await AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(null, "operator", caller.OperatorId, "feature_idea.updated", "feature_idea", ideaId, caller.CorrelationId,
                new { before, after, hadResponse, hasResponse = answer is not null }),
            cancellationToken);
        var item = (await ReadOperatorAsync(unitOfWork, null, ideaId, cancellationToken)).Single();
        await unitOfWork.CommitAsync(cancellationToken);
        return item;
    }

    private static async Task<List<OperatorFeatureIdeaView>> ReadOperatorAsync(UnitOfWork unitOfWork, string? status, Guid? ideaId, CancellationToken cancellationToken)
    {
        var items = new List<OperatorFeatureIdeaView>();
        await using var command = unitOfWork.Command(
            $"""
            SELECT {IdeaColumns}, a.display_name, coalesce(a.email, a.phone_e164)
            FROM marketplace.feature_ideas i
            JOIN identity.user_accounts a ON a.id = i.user_account_id
            WHERE ($1::uuid IS NULL OR i.id = $1) AND ($2::text IS NULL OR i.status = $2)
            ORDER BY i.created_at DESC, i.id DESC
            LIMIT {ListLimit}
            """,
            ideaId,
            status);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
        {
            items.Add(new OperatorFeatureIdeaView(
                ReadIdea(reader),
                reader.IsDBNull(9) ? null : reader.GetString(9),
                reader.IsDBNull(10) ? null : reader.GetString(10)));
        }

        return items;
    }

    private static FeatureIdeaView ReadIdea(Npgsql.NpgsqlDataReader reader) => new(
        reader.GetGuid(0),
        reader.GetString(1),
        reader.GetString(2),
        reader.GetString(3),
        reader.IsDBNull(4) ? null : reader.GetString(4),
        reader.GetString(5),
        reader.IsDBNull(6) ? null : reader.GetString(6),
        reader.GetFieldValue<DateTimeOffset>(7),
        reader.GetFieldValue<DateTimeOffset>(8));

    private Task<UnitOfWork> BeginPlatformAsync(CancellationToken cancellationToken) =>
        UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
}
