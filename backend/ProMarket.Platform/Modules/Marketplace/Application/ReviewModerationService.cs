using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Marketplace.Domain;

namespace ProMarket.Platform.Modules.Marketplace.Application;

public sealed record ReviewReportView(Guid Id, string Reason, string? Note, string ReportedBy, DateTimeOffset CreatedAt);

/// <summary>A reported review in the operator's queue, with its open reports, oldest report first.</summary>
public sealed record ModerationItem(
    Guid ReviewId,
    Guid OrganizationId,
    string BusinessSlug,
    string BusinessName,
    string? ReviewerName,
    ReviewScores Scores,
    string? Text,
    string Status,
    DateTimeOffset CreatedAt,
    string? Reply,
    IReadOnlyList<ReviewReportView> Reports);

/// <summary>
/// The operator's moderation of reported reviews (docs/55 section 6, task M-8). A business or a customer reports; the
/// operator decides within 3 days to keep the review published or hide it, and that decision closes every open report
/// on it. Runs as the platform role, which may change only a review's status and a report's decision. Every decision
/// is audited with the operator as the actor, without the review's text.
/// </summary>
public interface IReviewModerationService
{
    Task<IReadOnlyList<ModerationItem>> QueueAsync(CancellationToken cancellationToken);

    /// <summary>`publish` keeps or restores the review; `hide` hides it from the public page and the rating.</summary>
    Task<ModerationItem> DecideAsync(OperatorContext caller, Guid reviewId, string? decision, CancellationToken cancellationToken);
}

public sealed class ReviewModerationService(IDataSourceProvider dataSources, TimeProvider? clock = null) : IReviewModerationService
{
    private readonly TimeProvider time = clock ?? TimeProvider.System;

    public async Task<IReadOnlyList<ModerationItem>> QueueAsync(CancellationToken cancellationToken)
    {
        await using var unitOfWork = await BeginAsync(cancellationToken);
        return await ReadAsync(unitOfWork, null, cancellationToken);
    }

    public async Task<ModerationItem> DecideAsync(OperatorContext caller, Guid reviewId, string? decision, CancellationToken cancellationToken)
    {
        var (status, reportDecision) = decision switch
        {
            "publish" => ("published", "published"),
            "hide" => ("hidden_by_operator", "hidden"),
            _ => throw new DomainRuleViolationException(ViolationKind.Validation, "moderation.decision_invalid", "Choose publish or hide.", "decision")
        };

        await using var unitOfWork = await BeginAsync(cancellationToken);
        Guid organizationId;
        string before;
        await using (var read = unitOfWork.Command("SELECT organization_id, status FROM marketplace.reviews WHERE id = $1 FOR UPDATE", reviewId))
        await using (var reader = await read.ExecuteReaderAsync(cancellationToken))
        {
            if (!await reader.ReadAsync(cancellationToken))
            {
                throw new DomainRuleViolationException(ViolationKind.NotFound, "review.not_found", "Review not found.");
            }

            organizationId = reader.GetGuid(0);
            before = reader.GetString(1);
        }

        var now = time.GetUtcNow();
        await using (var update = unitOfWork.Command(
            "UPDATE marketplace.reviews SET status = $3, updated_at = $4 WHERE organization_id = $1 AND id = $2",
            organizationId,
            reviewId,
            status,
            now))
        {
            await update.ExecuteNonQueryAsync(cancellationToken);
        }

        int closed;
        await using (var close = unitOfWork.Command(
            "UPDATE marketplace.review_reports SET decided_at = $3, decision = $4, decided_by = $5 WHERE organization_id = $1 AND review_id = $2 AND decided_at IS NULL",
            organizationId,
            reviewId,
            now,
            reportDecision,
            caller.OperatorId))
        {
            closed = await close.ExecuteNonQueryAsync(cancellationToken);
        }

        await AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(organizationId, "operator", caller.OperatorId, "review.moderated", "review", reviewId, caller.CorrelationId, new { before, after = status, reportsClosed = closed }),
            cancellationToken);

        // The directory's rating follows the decision at once (published reviews only count).
        await DirectoryIndex.RefreshAsync(unitOfWork, organizationId, now, cancellationToken);
        var item = (await ReadAsync(unitOfWork, reviewId, cancellationToken)).Single();
        await unitOfWork.CommitAsync(cancellationToken);
        return item;
    }

    /// <summary>Reviews with an open report or held by the pre-screen (the queue), or the one review just decided.</summary>
    private static async Task<List<ModerationItem>> ReadAsync(UnitOfWork unitOfWork, Guid? reviewId, CancellationToken cancellationToken)
    {
        var items = new List<ModerationItem>();
        await using (var command = unitOfWork.Command(
            """
            SELECT r.id, r.organization_id, o.slug, o.display_name, r.reviewer_name, r.score_quality, r.score_price, r.score_time,
                   r.score_attitude, r.text, r.status, r.created_at, r.business_reply
            FROM marketplace.reviews r
            JOIN organizations.organizations o ON o.id = r.organization_id
            WHERE ($1::uuid IS NOT NULL AND r.id = $1)
               OR ($1::uuid IS NULL AND (r.status = 'held' OR EXISTS (
                   SELECT 1 FROM marketplace.review_reports p WHERE p.organization_id = r.organization_id AND p.review_id = r.id AND p.decided_at IS NULL)))
            ORDER BY coalesce((SELECT min(p.created_at) FROM marketplace.review_reports p
                               WHERE p.organization_id = r.organization_id AND p.review_id = r.id AND p.decided_at IS NULL), r.created_at), r.id
            LIMIT 200
            """,
            reviewId))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                items.Add(new ModerationItem(
                    reader.GetGuid(0),
                    reader.GetGuid(1),
                    reader.GetString(2),
                    reader.GetString(3),
                    reader.IsDBNull(4) ? null : reader.GetString(4),
                    new ReviewScores(reader.GetInt16(5), reader.GetInt16(6), reader.GetInt16(7), reader.GetInt16(8)),
                    reader.IsDBNull(9) ? null : reader.GetString(9),
                    reader.GetString(10),
                    reader.GetFieldValue<DateTimeOffset>(11),
                    reader.IsDBNull(12) ? null : reader.GetString(12),
                    []));
            }
        }

        if (items.Count == 0)
        {
            return items;
        }

        var reports = items.ToDictionary(i => i.ReviewId, _ => new List<ReviewReportView>());
        await using (var command = unitOfWork.Command(
            """
            SELECT review_id, id, reason, note, reported_by, created_at FROM marketplace.review_reports
            WHERE review_id = ANY($1::uuid[]) AND (decided_at IS NULL OR $2)
            ORDER BY created_at
            """,
            items.Select(i => i.ReviewId).ToArray(),
            reviewId is not null))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                reports[reader.GetGuid(0)].Add(new ReviewReportView(
                    reader.GetGuid(1), reader.GetString(2), reader.IsDBNull(3) ? null : reader.GetString(3), reader.GetString(4), reader.GetFieldValue<DateTimeOffset>(5)));
            }
        }

        return [.. items.Select(i => i with { Reports = reports[i.ReviewId] })];
    }

    private Task<UnitOfWork> BeginAsync(CancellationToken cancellationToken) =>
        UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
}
