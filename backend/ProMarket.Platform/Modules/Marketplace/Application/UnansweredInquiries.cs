using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Marketplace.Domain;
using ProMarket.Platform.Modules.Notifications.Application;

namespace ProMarket.Platform.Modules.Marketplace.Application;

/// <summary>
/// Rule R-7 (docs/51 section 4, docs/56 section 1.3, task INQ-2): the Worker's daily run (`retention.daily`, no schedule
/// of its own) pauses a listed business whose last three inquiries went unanswered for 24 hours
/// (<see cref="UnansweredRule"/>). The pause is stored on the business (`unanswered_paused_at`) and is part of rule
/// R-1 (<see cref="ListingRule.Paused"/>), so the stored `listed`, the directory row and the public page follow in the
/// same transaction. Each active owner gets a `business.paused` notice (inbox and push); the audit has the inquiry ids.
///
/// The pause is lifted by <see cref="ResumeAsync"/>: the owner's "resume" in the console, or the business answering any
/// inquiry. Either restarts the count (`unanswered_counted_from`), so the inquiries behind one pause never cause the next.
/// </summary>
public static class UnansweredInquiries
{
    /// <summary>How many of a business's latest inquiries the run reads; the rule needs three that count.</summary>
    private const int Recent = 20;

    private const string CandidatesSql =
        """
        SELECT b.organization_id, b.unanswered_counted_from, i.id, i.created_at, i.first_reply_at, i.closed_at, i.erased_at IS NOT NULL
        FROM marketplace.businesses b
        JOIN organizations.organizations o ON o.id = b.organization_id AND o.status = 'active'
        JOIN LATERAL (
            SELECT i.id, i.created_at, i.first_reply_at, i.closed_at, i.erased_at
            FROM marketplace.inquiries i
            WHERE i.organization_id = b.organization_id
              AND i.created_at <= $1 AND i.created_at > $2
              AND i.created_at > coalesce(b.unanswered_counted_from, '-infinity'::timestamptz)
            ORDER BY i.created_at DESC
            LIMIT 20) i ON true
        WHERE b.listed AND b.unanswered_paused_at IS NULL
        ORDER BY b.organization_id
        """;

    /// <summary>Pauses the businesses the rule catches, as the platform role; returns how many were paused. Safe to run twice.</summary>
    public static async Task<int> PauseDueAsync(IDataSourceProvider dataSources, TimeProvider clock, CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        var byBusiness = new Dictionary<Guid, (DateTimeOffset? From, List<UnansweredFacts> Inquiries)>();
        await using (var command = unitOfWork.Command(CandidatesSql, now - UnansweredRule.Window, now - UnansweredRule.Lookback))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                var organization = reader.GetGuid(0);
                if (!byBusiness.TryGetValue(organization, out var entry))
                {
                    entry = (reader.IsDBNull(1) ? null : reader.GetFieldValue<DateTimeOffset>(1), []);
                    byBusiness[organization] = entry;
                }

                if (entry.Inquiries.Count < Recent)
                {
                    entry.Inquiries.Add(new UnansweredFacts(
                        reader.GetGuid(2),
                        reader.GetFieldValue<DateTimeOffset>(3),
                        reader.IsDBNull(4) ? null : reader.GetFieldValue<DateTimeOffset>(4),
                        reader.IsDBNull(5) ? null : reader.GetFieldValue<DateTimeOffset>(5),
                        reader.GetBoolean(6)));
                }
            }
        }

        var paused = 0;
        foreach (var (organization, (from, inquiries)) in byBusiness)
        {
            var decision = UnansweredRule.Evaluate(inquiries, now, from);
            if (!decision.Pause)
            {
                continue;
            }

            await using (var pause = unitOfWork.Command(
                "UPDATE marketplace.businesses SET unanswered_paused_at = $2 WHERE organization_id = $1 AND unanswered_paused_at IS NULL",
                organization,
                now))
            {
                if (await pause.ExecuteNonQueryAsync(cancellationToken) == 0)
                {
                    continue;
                }
            }

            var correlation = $"r7-{now:yyyyMMdd}-{organization:N}";
            await AuditWriter.WriteAsync(
                unitOfWork,
                new AuditEvent(organization, "system", null, "business.paused", "business", organization, correlation, new { rule = "R-7", inquiryIds = decision.Unanswered }),
                cancellationToken);
            await MarketplaceService.StoreListingAsync(unitOfWork, organization, "system", null, correlation, now, cancellationToken);
            await NotifyOwnersAsync(unitOfWork, organization, now, cancellationToken);
            paused++;
        }

        await unitOfWork.CommitAsync(cancellationToken);
        return paused;
    }

    /// <summary>
    /// Lifts the pause inside the caller's transaction (app role in the business's tenant): stores R-1 again, refreshes
    /// the directory row and audits `business.resumed` with <paramref name="by"/> (`owner` or `reply`). False when the
    /// business was not paused.
    /// </summary>
    public static async Task<bool> ResumeAsync(
        UnitOfWork unitOfWork, Guid organizationId, Guid actorId, string correlationId, string by, DateTimeOffset now, CancellationToken cancellationToken)
    {
        await using (var resume = unitOfWork.Command(
            """
            UPDATE marketplace.businesses SET unanswered_paused_at = NULL, unanswered_counted_from = $2
            WHERE organization_id = $1 AND unanswered_paused_at IS NOT NULL
            """,
            organizationId,
            now))
        {
            if (await resume.ExecuteNonQueryAsync(cancellationToken) == 0)
            {
                return false;
            }
        }

        await AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(organizationId, "user", actorId, "business.resumed", "business", organizationId, correlationId, new { rule = "R-7", by }),
            cancellationToken);
        await MarketplaceService.StoreListingAsync(unitOfWork, organizationId, "user", actorId, correlationId, now, cancellationToken);
        return true;
    }

    /// <summary>Each active owner of the business hears about the pause (inbox and push), once per pause.</summary>
    private static async Task NotifyOwnersAsync(UnitOfWork unitOfWork, Guid organizationId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        var owners = new List<Guid>();
        await using (var command = unitOfWork.Command(
            """
            SELECT p.id FROM organizations.memberships m
            JOIN people.people p ON p.organization_id = m.organization_id AND p.membership_id = m.id
            WHERE m.organization_id = $1 AND m.role = 'owner' AND m.status = 'active' AND p.status = 'active'
            """,
            organizationId))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                owners.Add(reader.GetGuid(0));
            }
        }

        foreach (var owner in owners)
        {
            await NotificationRequests.WriteAsync(
                unitOfWork,
                new NotificationRequest(organizationId, owner, "business.paused", "business", organizationId, new Dictionary<string, Guid> { ["organizationId"] = organizationId }, now.ToString("O")),
                cancellationToken);
        }
    }
}
