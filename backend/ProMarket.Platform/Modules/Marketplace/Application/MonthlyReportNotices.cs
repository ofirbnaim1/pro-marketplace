using System.Globalization;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Marketplace.Domain;
using ProMarket.Platform.Modules.Notifications.Application;

namespace ProMarket.Platform.Modules.Marketplace.Application;

/// <summary>
/// The monthly report's notice (GROW-1): on the 1st of each month the owners of a business whose plan includes
/// `report.monthly` get "הדוח החודשי שלך מוכן" in their inbox (and push) with last month's headline numbers.
///
/// Runs in the Worker's daily run (the `retention.daily` message, like <see cref="InquiryReviewRequests"/>) as the
/// platform role. It acts on the first <see cref="DaysAfterFirst"/> days of a month, so a missed day is caught up; the
/// notification's dedupe key holds the month, so a rerun, a second run on the same day or the catch-up day after sends
/// nothing twice. A business created after the month ended gets no report for it.
/// </summary>
public static class MonthlyReportNotices
{
    /// <summary>Days from the 1st on during which the notice may still be sent (the catch-up).</summary>
    public const int DaysAfterFirst = 3;

    private const string OwnersSql =
        """
        SELECT o.id, p.id
        FROM organizations.organizations o
        JOIN marketplace.businesses b ON b.organization_id = o.id
        JOIN billing.subscriptions s ON s.organization_id = o.id AND s.state IN ('trialing', 'active', 'past_due', 'grace')
        JOIN billing.plan_entitlements e ON e.plan_version_id = s.plan_version_id AND e.key = 'report.monthly' AND e.value::text = 'true'
        JOIN organizations.memberships m ON m.organization_id = o.id AND m.role = 'owner' AND m.status = 'active'
        JOIN people.people p ON p.organization_id = o.id AND p.membership_id = m.id AND p.status = 'active'
        WHERE o.status = 'active' AND o.created_at < $1
        ORDER BY o.id, p.id
        """;

    /// <summary>Sends the notices that are due; returns how many owners were told.</summary>
    public static async Task<int> SendDueAsync(IDataSourceProvider dataSources, TimeProvider clock, CancellationToken cancellationToken)
    {
        var today = IsraelCalendar.Today(clock.GetUtcNow());
        if (today.Day > DaysAfterFirst)
        {
            return 0;
        }

        var month = BusinessReportRules.Last(today);
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        var owners = new List<(Guid Organization, Guid Person)>();
        await using (var command = unitOfWork.Command(OwnersSql, month.Next.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc)))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                owners.Add((reader.GetGuid(0), reader.GetGuid(1)));
            }
        }

        var told = 0;
        var numbers = new Dictionary<Guid, BusinessMonthStats>();
        foreach (var (organization, person) in owners)
        {
            if (!numbers.TryGetValue(organization, out var stats))
            {
                numbers[organization] = stats = await BusinessReportQueries.MonthAsync(unitOfWork, organization, month, cancellationToken);
            }

            var values = new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["report.month"] = MonthName(month),
                ["report.views"] = stats.PageViews.ToString(CultureInfo.InvariantCulture),
                ["report.inquiries"] = stats.Inquiries.ToString(CultureInfo.InvariantCulture)
            };
            var written = await NotificationRequests.WriteAsync(
                unitOfWork,
                new NotificationRequest(organization, person, "report.monthly", "person", person, new Dictionary<string, Guid> { ["organizationId"] = organization }, month.Key, Values: values),
                cancellationToken);
            told += written is null ? 0 : 1;
        }

        await unitOfWork.CommitAsync(cancellationToken);
        return told;
    }

    private static readonly string[] HebrewMonths =
        ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];

    /// <summary>"דצמבר 2026".</summary>
    private static string MonthName(ReportMonth month) => $"{HebrewMonths[month.Start.Month - 1]} {month.Start.Year.ToString(CultureInfo.InvariantCulture)}";
}
