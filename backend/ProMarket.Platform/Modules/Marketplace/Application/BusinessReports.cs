using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Billing;
using ProMarket.Platform.Modules.Marketplace.Domain;

namespace ProMarket.Platform.Modules.Marketplace.Application;

/// <summary>One month's numbers of a business (GROW-1). Null where nothing was measured: no answered inquiry, no review.</summary>
public sealed record BusinessMonthStats(
    int PageViews,
    int ContactStarts,
    int Inquiries,
    int InquiriesWon,
    int? FirstReplyMinutes,
    int NewReviews,
    decimal? RatingAverage);

/// <summary>The business's published rating over all time.</summary>
public sealed record OverallRatingView(decimal? Average, int Count);

/// <summary>The report of one month with the month before it, for comparison.</summary>
public sealed record BusinessReportView(
    string Month,
    string PreviousMonth,
    BusinessMonthStats Current,
    BusinessMonthStats Previous,
    OverallRatingView Overall);

/// <summary>
/// The monthly report (GROW-1, docs/51 "Monthly report"): page views, contact starts, inquiries, inquiries won,
/// median minutes to the first reply, new reviews and their average, each with the month before. Computed from the
/// tables the business already has; <c>report.monthly</c> is a plan entitlement (docs/53), so a plan without it gets 403.
/// </summary>
public interface IBusinessReportService
{
    Task<BusinessReportView> GetAsync(TenantContext tenant, string? month, CancellationToken cancellationToken);
}

public sealed class BusinessReportService(IDataSourceProvider dataSources, TimeProvider? clock = null) : IBusinessReportService
{
    private readonly TimeProvider time = clock ?? TimeProvider.System;

    public async Task<BusinessReportView> GetAsync(TenantContext tenant, string? month, CancellationToken cancellationToken)
    {
        if (!tenant.Has(Permissions.MarketplacePageEdit))
        {
            throw new DomainRuleViolationException(ViolationKind.Forbidden, "permission.denied", "Only the owner reads the business's report.");
        }

        var wanted = BusinessReportRules.Parse(month, IsraelCalendar.Today(time.GetUtcNow()));
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, tenant.UserAccountId, tenant.OrganizationId, cancellationToken);
        var entitlements = await BillingService.EntitlementsAsync(unitOfWork, tenant.OrganizationId, cancellationToken);
        if (!entitlements.TryGetValue("report.monthly", out var included) || included.ValueKind != System.Text.Json.JsonValueKind.True)
        {
            throw new DomainRuleViolationException(ViolationKind.Forbidden, "entitlement.not_included", "Your plan does not include the monthly report.");
        }

        var current = await BusinessReportQueries.MonthAsync(unitOfWork, tenant.OrganizationId, wanted, cancellationToken);
        var previous = await BusinessReportQueries.MonthAsync(unitOfWork, tenant.OrganizationId, wanted.Previous, cancellationToken);
        var overall = await BusinessReportQueries.OverallRatingAsync(unitOfWork, tenant.OrganizationId, cancellationToken);
        return new BusinessReportView(wanted.Key, wanted.Previous.Key, current, previous, overall);
    }
}

/// <summary>
/// The report's statements, shared by the console's read (application role, row-level security) and the monthly
/// notice (platform role, column grants of migration 0120). A month is two Israel calendar days; times are compared
/// as the instants those midnights are.
/// </summary>
public static class BusinessReportQueries
{
    public static async Task<BusinessMonthStats> MonthAsync(UnitOfWork unitOfWork, Guid organizationId, ReportMonth month, CancellationToken cancellationToken)
    {
        int views = 0, contacts = 0;
        await using (var stats = unitOfWork.Command(
            "SELECT coalesce(sum(page_views), 0)::int, coalesce(sum(contact_starts), 0)::int FROM marketplace.business_stats_daily WHERE organization_id = $1 AND day >= $2 AND day < $3",
            organizationId, month.Start, month.Next))
        await using (var reader = await stats.ExecuteReaderAsync(cancellationToken))
        {
            if (await reader.ReadAsync(cancellationToken))
            {
                views = reader.GetInt32(0);
                contacts = reader.GetInt32(1);
            }
        }

        var minutes = new List<int>();
        int inquiries = 0;
        await using (var asked = unitOfWork.Command(
            $"""
            SELECT round(extract(epoch FROM i.first_reply_at - i.created_at) / 60)::int
            FROM marketplace.inquiries i
            WHERE i.organization_id = $1 AND {InZone("i.created_at")}
            ORDER BY i.created_at
            LIMIT 5000
            """,
            organizationId, month.Start, month.Next))
        await using (var reader = await asked.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                inquiries++;
                if (!reader.IsDBNull(0))
                {
                    minutes.Add(Math.Max(0, reader.GetInt32(0)));
                }
            }
        }

        long won;
        await using (var wonCommand = unitOfWork.Command(
            $"SELECT count(*) FROM marketplace.inquiries i WHERE i.organization_id = $1 AND i.status = 'won' AND {InZone("i.done_at")}",
            organizationId, month.Start, month.Next))
        {
            won = (long)(await wonCommand.ExecuteScalarAsync(cancellationToken))!;
        }

        int reviews;
        decimal? average;
        await using (var reviewCommand = unitOfWork.Command(
            $"""
            SELECT count(*)::int, round(avg((r.score_quality + r.score_price + r.score_time + r.score_attitude) / 4.0), 2)
            FROM marketplace.reviews r
            WHERE r.organization_id = $1 AND r.status = 'published' AND {InZone("r.created_at")}
            """,
            organizationId, month.Start, month.Next))
        await using (var reader = await reviewCommand.ExecuteReaderAsync(cancellationToken))
        {
            await reader.ReadAsync(cancellationToken);
            reviews = reader.GetInt32(0);
            average = reader.IsDBNull(1) ? null : reader.GetDecimal(1);
        }

        return new BusinessMonthStats(views, contacts, inquiries, (int)won, BusinessReportRules.MedianMinutes(minutes), reviews, average);
    }

    public static async Task<OverallRatingView> OverallRatingAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command("SELECT review_count, score_overall FROM marketplace.business_ratings WHERE organization_id = $1", organizationId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
        {
            return new OverallRatingView(null, 0);
        }

        decimal? average = reader.IsDBNull(1) ? null : reader.GetDecimal(1);
        return new OverallRatingView(average, reader.GetInt32(0));
    }

    /// <summary>`column` falls in the Israel calendar days $2 (inclusive) to $3 (exclusive).</summary>
    private static string InZone(string column) =>
        $"{column} >= ($2::date)::timestamp AT TIME ZONE '{IsraelCalendar.ZoneId}' AND {column} < ($3::date)::timestamp AT TIME ZONE '{IsraelCalendar.ZoneId}'";
}
