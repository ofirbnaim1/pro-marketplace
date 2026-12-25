using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Marketplace.Application;
using ProMarket.Platform.Modules.Privacy.Application;

namespace ProMarket.Platform.Modules.Retention.Application;

/// <summary>What one daily run did, in counts only.</summary>
public sealed record DailyRunResult(
    int Invitations,
    int InboxItems,
    int Deliveries,
    int Announcements,
    PrivacyRetentionResult? Privacy,
    int? LocalMediaFiles,
    int? ReviewRequests,
    int? PausedForUnanswered,
    int? Listed);

/// <summary>
/// The work of the daily `retention.daily` message (EventBridge Scheduler puts it on the work queue once a day), in
/// order: the platform's retention (<see cref="RetentionJob"/>), the marketplace's privacy retention (task PRIV-1),
/// the local picture sweep (development only), review requests after inquiries (docs/55 section 3.1), rule R-7's
/// pause for unanswered inquiries (task INQ-2) and, last, the directory rebuild (docs/54 section 2), which repairs
/// drift and sees every change above. The Worker runs it from SQS; a local run runs the same object from
/// `pnpm dev:daily` (docs/local-run/README.md). Each step is optional so tests can run one part.
/// </summary>
public sealed class DailyRun(
    RetentionJob retention,
    PrivacyRetentionJob? privacy = null,
    LocalMediaOrphanSweep? localMedia = null,
    Func<CancellationToken, Task<int>>? issueReviewRequests = null,
    Func<CancellationToken, Task<int>>? pauseUnanswered = null,
    Func<CancellationToken, Task<int>>? rebuildDirectory = null)
{
    /// <summary>Every step, as deployed.</summary>
    public static DailyRun Standard(IDataSourceProvider dataSources, TimeProvider clock, LocalMediaOrphanSweep? localMedia = null) =>
        new(
            new RetentionJob(dataSources, clock, RetentionPolicy.Default),
            new PrivacyRetentionJob(dataSources, clock, PrivacyRetentionPolicy.Default),
            localMedia,
            cancellationToken => InquiryReviewRequests.IssueDueAsync(dataSources, clock, cancellationToken),
            cancellationToken => UnansweredInquiries.PauseDueAsync(dataSources, clock, cancellationToken),
            cancellationToken => DirectoryIndex.RebuildAsync(dataSources, clock, cancellationToken));

    public async Task<DailyRunResult> RunAsync(CancellationToken cancellationToken)
    {
        var (invitations, inboxItems, deliveries, announcements) = await retention.RunAsync(cancellationToken);
        var privacyResult = privacy is null ? null : await privacy.RunAsync(cancellationToken);
        int? files = localMedia is null ? null : await localMedia.RunAsync(cancellationToken);
        int? asked = issueReviewRequests is null ? null : await issueReviewRequests(cancellationToken);
        int? paused = pauseUnanswered is null ? null : await pauseUnanswered(cancellationToken);
        int? listed = rebuildDirectory is null ? null : await rebuildDirectory(cancellationToken);
        return new DailyRunResult(invitations, inboxItems, deliveries, announcements, privacyResult, files, asked, paused, listed);
    }
}
