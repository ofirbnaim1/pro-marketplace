using ProMarket.Platform.BuildingBlocks.Persistence;

namespace ProMarket.Platform.Modules.Privacy.Application;

/// <summary>
/// How long the marketplace keeps what it no longer needs (task PRIV-1; docs/legal/data-inventory.md section 3,
/// privacy policy section 7). Every period counts from a time the row already has.
/// </summary>
public sealed record PrivacyRetentionPolicy(int InquiryChatMonths, int UnusedReviewLinkDaysAfterExpiry, int UsedReviewLinkDays, int PhoneChallengeHours)
{
    /// <summary>
    /// Chat: 24 months after the inquiry's last activity (docs/56 section 4). Unused review links: 30 days after they
    /// expire, past the daily run's catch-up window so a deleted link is never issued again. Used links: 180 days,
    /// twice the 90-day one-review rule (R-4) that reads the phone hash. Phone sign-in challenges: a day (docs/56 3.2).
    /// </summary>
    public static PrivacyRetentionPolicy Default { get; } = new(24, 30, 180, 24);
}

/// <summary>What one run removed.</summary>
public sealed record PrivacyRetentionResult(int InquiriesPurged, int MessagesDeleted, int ReviewLinksDeleted, int ReviewLinksRedacted, int PhoneChallengesDeleted, int MediaReleased, int UnsentPhotosReleased = 0);

/// <summary>
/// The marketplace half of the daily retention run, as the platform role, in the Worker's existing `retention.daily`
/// message (no schedule of its own). Safe to run twice; logs counts only.
/// </summary>
public sealed class PrivacyRetentionJob(IDataSourceProvider dataSources, TimeProvider clock, PrivacyRetentionPolicy policy)
{
    /// <summary>What an inquiry's description becomes when its chat is purged or its customer is erased (the column is required).</summary>
    public const string RemovedText = "[התוכן נמחק לפי מדיניות השמירה]";

    /// <summary>How long a chat photo may wait between its upload and the message that sends it.</summary>
    /// <summary>How long an anonymous contact click is kept.</summary>
    public const int ContactEventDays = 400;

    public static readonly TimeSpan UnsentPhotoGrace = TimeSpan.FromDays(1);

    public async Task<PrivacyRetentionResult> RunAsync(CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);

        // 1. Inquiries whose last message or status change is older than the chat period: the business's inbox keeps
        //    the row (trade, city, status, dates), never the words. An inquiry left open with no activity counts the same.
        var cutoff = now.AddMonths(-policy.InquiryChatMonths);
        var purged = new List<(Guid Organization, Guid Inquiry)>();
        await using (var select = unitOfWork.Command(
            """
            UPDATE marketplace.inquiries
            SET description = $2, neighbourhood = NULL, preferred_time = NULL, purged_at = $3
            WHERE purged_at IS NULL AND greatest(last_message_at, updated_at) <= $1
            RETURNING organization_id, id
            """,
            cutoff,
            RemovedText,
            now))
        await using (var reader = await select.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                purged.Add((reader.GetGuid(0), reader.GetGuid(1)));
            }
        }

        var messages = 0;
        var media = 0;
        foreach (var group in purged.GroupBy(p => p.Organization))
        {
            var inquiries = group.Select(p => p.Inquiry).ToArray();
            var mediaIds = new List<Guid>();
            await using (var delete = unitOfWork.Command(
                "DELETE FROM marketplace.inquiry_messages WHERE organization_id = $1 AND inquiry_id = ANY($2) RETURNING media_id",
                group.Key,
                inquiries))
            await using (var reader = await delete.ExecuteReaderAsync(cancellationToken))
            {
                while (await reader.ReadAsync(cancellationToken))
                {
                    messages++;
                    if (!await reader.IsDBNullAsync(0, cancellationToken))
                    {
                        mediaIds.Add(reader.GetGuid(0));
                    }
                }
            }

            media += await ReleaseMediaAsync(unitOfWork, group.Key, mediaIds, cancellationToken);
        }

        // 2. Review links never used: 30 days after expiry. No review points at them.
        await using var unused = unitOfWork.Command(
            "DELETE FROM marketplace.review_requests WHERE used_at IS NULL AND expires_at <= $1",
            now.AddDays(-policy.UnusedReviewLinkDaysAfterExpiry));
        var linksDeleted = await unused.ExecuteNonQueryAsync(cancellationToken);

        // 3. Used links stay (the review points at them) without the phone hash, last digits or the business's label.
        await using var used = unitOfWork.Command(
            """
            UPDATE marketplace.review_requests
            SET phone_hash = NULL, phone_last4 = NULL, customer_label = NULL, redacted_at = $2
            WHERE used_at IS NOT NULL AND used_at <= $1 AND redacted_at IS NULL
            """,
            now.AddDays(-policy.UsedReviewLinkDays),
            now);
        var linksRedacted = await used.ExecuteNonQueryAsync(cancellationToken);

        // 4. Phone sign-in challenges: only a code's HMAC and the phone, needed for minutes.
        await using var challenges = unitOfWork.Command(
            "DELETE FROM identity.phone_sign_in_challenges WHERE created_at <= $1",
            now.AddHours(-policy.PhoneChallengeHours));
        var challengesDeleted = await challenges.ExecuteNonQueryAsync(cancellationToken);

        // 5. Chat photos uploaded but never sent (task INQ-2): a day after the upload no message will carry them.
        await using var unsent = unitOfWork.Command(
            """
            UPDATE media.media_objects o SET status = 'deleted', updated_at = now()
            WHERE o.purpose = 'inquiry_photo' AND o.status IN ('pending', 'ready') AND o.created_at <= $1
              AND NOT EXISTS (SELECT 1 FROM marketplace.inquiry_messages m WHERE m.organization_id = o.organization_id AND m.media_id = o.id)
            """,
            now - UnsentPhotoGrace);
        var unsentReleased = await unsent.ExecuteNonQueryAsync(cancellationToken);

        // 6. Contact-click counts (task CONTACT-1): anonymous, and only the last 30 days are shown; kept 13 months for trends.
        await using (var clicks = unitOfWork.Command("DELETE FROM marketplace.contact_events WHERE occurred_at <= $1", now.AddDays(-ContactEventDays)))
        {
            await clicks.ExecuteNonQueryAsync(cancellationToken);
        }

        await unitOfWork.CommitAsync(cancellationToken);
        return new PrivacyRetentionResult(purged.Count, messages, linksDeleted, linksRedacted, challengesDeleted, media, unsentReleased);
    }

    /// <summary>Marks the pictures of removed messages deleted; their bytes follow (the local sweep, or the store's own cleanup).</summary>
    internal static async Task<int> ReleaseMediaAsync(UnitOfWork unitOfWork, Guid organizationId, IReadOnlyCollection<Guid> mediaIds, CancellationToken cancellationToken)
    {
        if (mediaIds.Count == 0)
        {
            return 0;
        }

        await using var update = unitOfWork.Command(
            "UPDATE media.media_objects SET status = 'deleted', updated_at = now() WHERE organization_id = $1 AND id = ANY($2) AND status <> 'deleted'",
            organizationId,
            mediaIds.ToArray());
        return await update.ExecuteNonQueryAsync(cancellationToken);
    }
}
