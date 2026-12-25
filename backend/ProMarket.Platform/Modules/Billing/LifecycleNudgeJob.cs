using System.Globalization;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Billing.Domain;
using ProMarket.Platform.Modules.Marketplace.Application;
using ProMarket.Platform.Modules.Marketplace.Domain;
using ProMarket.Platform.Modules.Notifications.Domain;

namespace ProMarket.Platform.Modules.Billing;

/// <summary>How many businesses each nudge reached in one run (counts only, for the Worker's log).</summary>
public sealed record NudgeSummary(int TrialWeek, int TrialSoon, int PageIncomplete, int InquiryWaiting, int PaymentFailed)
{
    public int Total => TrialWeek + TrialSoon + PageIncomplete + InquiryWaiting + PaymentFailed;
}

/// <summary>
/// The lifecycle nudges (GROW-2, docs/53 section 8): the follow-up a marketing or operations employee would do, sent
/// to a business's owners as an inbox notice and a push, once each. Runs in the Worker's `billing.daily` message after
/// the billing job, as the platform role. Every nudge is written together with its row in `notifications.nudge_log`
/// (business, kind, period) in one transaction: running the job twice, or after a failure, sends nothing twice.
///
/// - trial ends in 7 days and in 2 days (only while the business has not paid);
/// - the page is still not listed 3 days after sign-up (what is missing, with a link to fix it);
/// - an inquiry no one answered for 24 hours (one reminder per inquiry);
/// - a failed renewal (`past_due`): the console only showed a banner, so the owner is told too.
/// </summary>
public sealed class LifecycleNudgeJob(IDataSourceProvider dataSources)
{
    private const int BatchLimit = 500;

    public async Task<NudgeSummary> RunAsync(DateTimeOffset now, CancellationToken cancellationToken)
    {
        var zone = TimeZoneInfo.TryFindSystemTimeZoneById("Asia/Jerusalem", out var found) ? found : TimeZoneInfo.Utc;
        var (week, soon) = await TrialNudgesAsync(now, zone, cancellationToken);
        return new NudgeSummary(
            week,
            soon,
            await PageNudgesAsync(now, cancellationToken),
            await InquiryNudgesAsync(now, cancellationToken),
            await PaymentFailedNudgesAsync(now, zone, cancellationToken));
    }

    private async Task<(int Week, int Soon)> TrialNudgesAsync(DateTimeOffset now, TimeZoneInfo zone, CancellationToken cancellationToken)
    {
        var candidates = new List<(Guid Organization, string Name, string Slug, DateTimeOffset Ends)>();
        await using (var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken))
        await using (var command = unitOfWork.Command(
            $"""
            SELECT s.organization_id, o.display_name, o.slug, s.trial_ends_at
            FROM billing.subscriptions s
            JOIN organizations.organizations o ON o.id = s.organization_id AND o.status = 'active'
            WHERE s.state = 'trialing' AND s.trial_ends_at > $1 AND s.trial_ends_at <= $1 + make_interval(days => $2)
              AND NOT EXISTS (SELECT 1 FROM billing.invoices i WHERE i.organization_id = s.organization_id AND i.status = 'paid' AND i.amount_minor > 0)
            ORDER BY s.trial_ends_at
            LIMIT {BatchLimit}
            """,
            now, (int)NudgeRules.TrialWeek.TotalDays))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                candidates.Add((reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.GetFieldValue<DateTimeOffset>(3)));
            }
        }

        int week = 0, soon = 0;
        foreach (var (organization, name, slug, ends) in candidates)
        {
            if (NudgeRules.TrialNudge(SubscriptionStates.Trialing, ends, now) is not { } kind)
            {
                continue;
            }

            var left = kind == NudgeKinds.TrialSoon ? "בעוד יומיים" : "בעוד שבוע";
            var words = new TemplateWords(
                $"תקופת הניסיון מסתיימת {left}",
                $"תקופת הניסיון של {name} מסתיימת ב־{Date(ends, zone)}. כדי שהעסק יישאר בחיפוש, [בחרו מסלול בעמוד המנוי](/o/{slug}/billing).");
            if (await SendOnceAsync(organization, kind, ends.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), "person", organization, new Dictionary<string, Guid>(), words, cancellationToken))
            {
                week += kind == NudgeKinds.TrialWeek ? 1 : 0;
                soon += kind == NudgeKinds.TrialSoon ? 1 : 0;
            }
        }

        return (week, soon);
    }

    private async Task<int> PageNudgesAsync(DateTimeOffset now, CancellationToken cancellationToken)
    {
        var candidates = new List<(Guid Organization, string Name, string Slug, DateTimeOffset CreatedAt)>();
        await using (var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken))
        await using (var command = unitOfWork.Command(
            $"""
            SELECT o.id, o.display_name, o.slug, o.created_at
            FROM organizations.organizations o
            JOIN billing.subscriptions s ON s.organization_id = o.id AND s.state IN ('trialing', 'active', 'past_due')
            LEFT JOIN marketplace.businesses b ON b.organization_id = o.id
            WHERE o.status = 'active' AND o.created_at <= $1 AND o.created_at > $2 AND coalesce(b.listed, false) = false
            ORDER BY o.created_at
            LIMIT {BatchLimit}
            """,
            now - NudgeRules.PageGrace, now - NudgeRules.PageGiveUp))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                candidates.Add((reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.GetFieldValue<DateTimeOffset>(3)));
            }
        }

        var sent = 0;
        foreach (var (organization, name, slug, createdAt) in candidates)
        {
            // R-1's reasons, read the way the console shows them, in the same transaction as the log row.
            await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
            if (!await LogAsync(unitOfWork, organization, NudgeKinds.PageIncomplete, "signup", now, cancellationToken))
            {
                continue;
            }

            var page = await MarketplaceService.ReadPageAsync(unitOfWork, organization, cancellationToken);
            bool inReview;
            await using (var review = unitOfWork.Command(
                "SELECT coalesce(verification_submitted_at IS NOT NULL AND verification_status = 'pending', false) FROM marketplace.businesses WHERE organization_id = $1",
                organization))
            {
                inReview = await review.ExecuteScalarAsync(cancellationToken) is true;
            }

            var actionable = NudgeRules.Actionable(page.ListingMissing, inReview);
            if (page.Listed || !NudgeRules.PageNudgeDue(createdAt, now, actionable))
            {
                // Nothing to say: the log row is rolled back with the transaction, so a later run looks again.
                continue;
            }

            var where = actionable.Count == 1 && actionable[0] == ListingRule.Verification ? "verification" : "business";
            var words = new TemplateWords(
                "הדף שלך עדיין לא מופיע בחיפוש",
                $"הדף של {name} עדיין לא מופיע בחיפוש, ולקוחות לא יכולים למצוא אתכם. מה שחסר: {string.Join(", ", actionable.Select(NudgeRules.MissingLabel))}. [להשלמה](/o/{slug}/{where}).");
            await OwnerNotices.SendAsync(unitOfWork, organization, NudgeKinds.PageIncomplete, "person", organization, "signup", new Dictionary<string, Guid>(), words, cancellationToken);
            await AuditWriter.WriteAsync(
                unitOfWork,
                new AuditEvent(organization, "system", null, "nudge.sent", "organization", organization, $"nudges:{now:yyyy-MM-dd}", new { kind = NudgeKinds.PageIncomplete }),
                cancellationToken);
            await unitOfWork.CommitAsync(cancellationToken);
            sent++;
        }

        return sent;
    }

    private async Task<int> InquiryNudgesAsync(DateTimeOffset now, CancellationToken cancellationToken)
    {
        var candidates = new List<(Guid Organization, Guid Inquiry, string Slug, DateTimeOffset CreatedAt, string Status, DateTimeOffset? FirstReply)>();
        await using (var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken))
        {
            await using (var readable = unitOfWork.Command("SELECT to_regclass('marketplace.inquiries') IS NOT NULL"))
            {
                if (await readable.ExecuteScalarAsync(cancellationToken) is not true)
                {
                    return 0;
                }
            }

            await using var command = unitOfWork.Command(
                $"""
                SELECT i.organization_id, i.id, o.slug, i.created_at, i.status, i.first_reply_at
                FROM marketplace.inquiries i
                JOIN organizations.organizations o ON o.id = i.organization_id AND o.status = 'active'
                JOIN billing.subscriptions s ON s.organization_id = i.organization_id AND s.state IN ('trialing', 'active', 'past_due')
                WHERE i.status = 'new' AND i.first_reply_at IS NULL AND i.created_at <= $1 AND i.created_at > $2
                ORDER BY i.created_at
                LIMIT {BatchLimit}
                """,
                now - NudgeRules.InquiryWait, now - NudgeRules.InquiryStale);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken))
            {
                candidates.Add((
                    reader.GetGuid(0), reader.GetGuid(1), reader.GetString(2), reader.GetFieldValue<DateTimeOffset>(3), reader.GetString(4),
                    reader.IsDBNull(5) ? null : reader.GetFieldValue<DateTimeOffset>(5)));
            }
        }

        var sent = 0;
        foreach (var (organization, inquiry, slug, createdAt, status, firstReply) in candidates)
        {
            if (!NudgeRules.InquiryNudgeDue(status, firstReply, createdAt, now))
            {
                continue;
            }

            var words = new TemplateWords(
                "פנייה מחכה לתשובה כבר יום",
                $"פנייה מלקוח מחכה לתשובה יותר מ־24 שעות. לקוחות בוחרים את מי שעונה ראשון. [לפנייה](/o/{slug}/inquiries/{inquiry}).");
            if (await SendOnceAsync(organization, NudgeKinds.InquiryWaiting, inquiry.ToString(), "inquiry", inquiry, new Dictionary<string, Guid> { ["inquiryId"] = inquiry }, words, cancellationToken))
            {
                sent++;
            }
        }

        return sent;
    }

    private async Task<int> PaymentFailedNudgesAsync(DateTimeOffset now, TimeZoneInfo zone, CancellationToken cancellationToken)
    {
        var candidates = new List<(Guid Organization, string Name, string Slug, DateTimeOffset Grace)>();
        await using (var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken))
        await using (var command = unitOfWork.Command(
            $"""
            SELECT s.organization_id, o.display_name, o.slug, s.grace_ends_at
            FROM billing.subscriptions s
            JOIN organizations.organizations o ON o.id = s.organization_id AND o.status = 'active'
            WHERE s.state = 'past_due' AND s.grace_ends_at > $1
            ORDER BY s.grace_ends_at
            LIMIT {BatchLimit}
            """,
            now))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                candidates.Add((reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.GetFieldValue<DateTimeOffset>(3)));
            }
        }

        var sent = 0;
        foreach (var (organization, name, slug, grace) in candidates)
        {
            var words = new TemplateWords(
                "החיוב החודשי נכשל",
                $"החיוב החודשי של {name} נכשל. העסק ממשיך להופיע בחיפוש עד {Date(grace, zone)}. [לעדכון אמצעי התשלום](/o/{slug}/billing).");
            if (await SendOnceAsync(organization, NudgeKinds.PaymentFailed, grace.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), "person", organization, new Dictionary<string, Guid>(), words, cancellationToken))
            {
                sent++;
            }
        }

        return sent;
    }

    /// <summary>Writes the log row and the owners' notices in one transaction; false when this nudge was already sent.</summary>
    private async Task<bool> SendOnceAsync(
        Guid organizationId,
        string kind,
        string periodKey,
        string subjectType,
        Guid subjectId,
        IReadOnlyDictionary<string, Guid> data,
        TemplateWords words,
        CancellationToken cancellationToken)
    {
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        if (!await LogAsync(unitOfWork, organizationId, kind, periodKey, DateTimeOffset.UtcNow, cancellationToken))
        {
            return false;
        }

        await OwnerNotices.SendAsync(unitOfWork, organizationId, kind, subjectType, subjectId, periodKey, data, words, cancellationToken);
        await AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(organizationId, "system", null, "nudge.sent", "organization", organizationId, $"nudges:{periodKey}", new { kind }),
            cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return true;
    }

    private static async Task<bool> LogAsync(UnitOfWork unitOfWork, Guid organizationId, string kind, string periodKey, DateTimeOffset now, CancellationToken cancellationToken)
    {
        await using var insert = unitOfWork.Command(
            "INSERT INTO notifications.nudge_log (organization_id, kind, period_key, sent_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
            organizationId, kind, periodKey, now);
        return await insert.ExecuteNonQueryAsync(cancellationToken) == 1;
    }

    private static string Date(DateTimeOffset at, TimeZoneInfo zone) =>
        TimeZoneInfo.ConvertTime(at, zone).ToString("d.M.yyyy", CultureInfo.InvariantCulture);
}
