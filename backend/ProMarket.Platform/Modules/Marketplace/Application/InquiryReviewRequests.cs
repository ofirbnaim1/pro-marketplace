using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Notifications.Application;

namespace ProMarket.Platform.Modules.Marketplace.Application;

/// <summary>
/// Review requests after an inquiry (docs/55 section 3.1, docs/51 journey 2.1 step 7): 7 days after the business marked
/// the job won, or 14 days after an inquiry nobody marked won, lost or closed, the customer gets a single review link
/// bound to their account and a `review.request` notice (inbox and push) that points to the inquiry, where the app
/// opens the link (`POST /me/inquiries/{id}/review-link`).
///
/// Runs once a day in the Worker's daily run (the `retention.daily` message, no schedule of its own) as the platform
/// role. Each inquiry gets at most one request; a customer who already has an open link at the business or reviewed
/// it in the last 90 days gets none (<see cref="ReviewService.IssueForInquiryAsync(UnitOfWork, Guid, Guid, Guid, DateTimeOffset, CancellationToken)"/>).
/// Inquiries older than the window below are left alone, so a missed day is caught up and an old one is never asked.
/// </summary>
public static class InquiryReviewRequests
{
    public static readonly TimeSpan AfterWon = TimeSpan.FromDays(7);
    public static readonly TimeSpan AfterUnmarked = TimeSpan.FromDays(14);
    public static readonly TimeSpan CatchUp = TimeSpan.FromDays(30);

    private const string DueSql =
        """
        SELECT i.organization_id, i.id, i.customer_account_id, i.customer_person_id
        FROM marketplace.inquiries i
        JOIN organizations.organizations o ON o.id = i.organization_id AND o.status = 'active'
        WHERE i.customer_account_id IS NOT NULL
          AND ((i.status = 'won' AND i.done_at <= $1 AND i.done_at > $2)
               OR (i.status IN ('new', 'contacted', 'quoted') AND i.created_at <= $3 AND i.created_at > $4))
          AND NOT EXISTS (SELECT 1 FROM marketplace.review_requests r
                          WHERE r.organization_id = i.organization_id AND r.inquiry_id = i.id)
        ORDER BY i.organization_id, i.id
        LIMIT 500
        """;

    /// <summary>Issues the requests that are due; returns how many customers were asked.</summary>
    public static async Task<int> IssueDueAsync(IDataSourceProvider dataSources, TimeProvider clock, CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        var due = new List<(Guid Organization, Guid Inquiry, Guid Account, Guid Person)>();
        await using (var command = unitOfWork.Command(
            DueSql,
            now - AfterWon,
            now - AfterWon - CatchUp,
            now - AfterUnmarked,
            now - AfterUnmarked - CatchUp))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                due.Add((reader.GetGuid(0), reader.GetGuid(1), reader.GetGuid(2), reader.GetGuid(3)));
            }
        }

        var asked = 0;
        foreach (var (organization, inquiry, account, person) in due)
        {
            // The token is not kept: the customer's app asks for a fresh one on the inquiry (the link is bound to the account).
            if (await ReviewService.IssueForInquiryAsync(unitOfWork, organization, inquiry, account, now, cancellationToken) is null)
            {
                continue;
            }

            await NotificationRequests.WriteAsync(
                unitOfWork,
                new NotificationRequest(organization, person, "review.request", "inquiry", inquiry, new Dictionary<string, Guid> { ["inquiryId"] = inquiry }),
                cancellationToken);
            asked++;
        }

        await unitOfWork.CommitAsync(cancellationToken);
        return asked;
    }
}
