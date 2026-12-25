using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Media;

namespace ProMarket.Platform.Modules.Privacy.Application;

/// <summary>What erasure removed in one business.</summary>
public sealed record CustomerErasureResult(int Inquiries, int Messages, int People, IReadOnlyList<string> MediaKeys)
{
    public bool Any => Inquiries > 0 || Messages > 0 || People > 0;
}

/// <summary>
/// The marketplace part of a customer's erasure (task PRIV-1; docs/legal/data-inventory.md section 5), run by
/// account deletion inside its transaction, once per business, as the account inside that business's tenant.
///
/// - Inquiries: the customer's own messages lose their words and pictures and keep only their place and time; the
///   inquiry's free text (description, neighbourhood, preferred time) is replaced; an open inquiry is closed. The
///   business's own messages stay until the 24-month retention: they are the business's record of its work and may be
///   needed in a dispute or a review report.
/// - The person the inquiry made (source `inquiry`, not a member): anonymized as docs/27 erasure does (name, contact
///   points, notes, tags, notification rows). A person the business itself added (import, staff) is only detached
///   from the login, as before: it is the business's own customer record.
/// - Reviews are not touched here: the account's foreign keys clear the writer's name when the account row goes
///   (0108 `forget_reviewer`), and the review stays as "former customer" (docs/56 section 4).
/// </summary>
public static class CustomerErasure
{
    /// <summary>What an erased inquiry's description becomes (the column is required, 10 to 1500 characters).</summary>
    public const string ErasedText = "[התוכן נמחק לבקשת הלקוח]";

    /// <summary>The display name of an anonymized person (docs/27; PersonLifecycleService.ErasedName).</summary>
    public const string ErasedName = "נמחק";

    public static async Task<CustomerErasureResult> EraseInBusinessAsync(UnitOfWork unitOfWork, Guid organizationId, Guid accountId, CancellationToken cancellationToken)
    {
        var inquiries = new List<Guid>();
        await using (var command = unitOfWork.Command(
            "SELECT id FROM marketplace.inquiries WHERE organization_id = $1 AND customer_account_id = $2 ORDER BY id FOR UPDATE",
            organizationId,
            accountId))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                inquiries.Add(reader.GetGuid(0));
            }
        }

        var messages = 0;
        var mediaKeys = new List<string>();
        if (inquiries.Count > 0)
        {
            var ids = inquiries.ToArray();
            var pictures = new List<(Guid Id, string Purpose)>();
            await using (var command = unitOfWork.Command(
                """
                SELECT o.id, o.purpose FROM marketplace.inquiry_messages m
                JOIN media.media_objects o ON o.organization_id = m.organization_id AND o.id = m.media_id
                WHERE m.organization_id = $1 AND m.inquiry_id = ANY($2) AND m.author = 'customer' AND m.media_id IS NOT NULL
                """,
                organizationId,
                ids))
            await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
            {
                while (await reader.ReadAsync(cancellationToken))
                {
                    pictures.Add((reader.GetGuid(0), reader.GetString(1)));
                }
            }

            await using (var erase = unitOfWork.Command(
                """
                UPDATE marketplace.inquiry_messages SET body = NULL, media_id = NULL, erased_at = now()
                WHERE organization_id = $1 AND inquiry_id = ANY($2) AND author = 'customer' AND erased_at IS NULL
                """,
                organizationId,
                ids))
            {
                messages = await erase.ExecuteNonQueryAsync(cancellationToken);
            }

            if (pictures.Count > 0)
            {
                await using var release = unitOfWork.Command(
                    "UPDATE media.media_objects SET status = 'deleted', updated_at = now() WHERE organization_id = $1 AND id = ANY($2) AND status <> 'deleted'",
                    organizationId,
                    pictures.Select(p => p.Id).ToArray());
                await release.ExecuteNonQueryAsync(cancellationToken);
                mediaKeys.AddRange(pictures.SelectMany(p => MediaKeys.Objects(organizationId, p.Id, p.Purpose)));
            }

            await using var inquiry = unitOfWork.Command(
                """
                UPDATE marketplace.inquiries
                SET description = $3, neighbourhood = NULL, preferred_time = NULL, erased_at = now(),
                    status = CASE WHEN status IN ('won', 'lost', 'closed') THEN status ELSE 'closed' END,
                    closed_at = CASE WHEN status IN ('won', 'lost') THEN closed_at ELSE coalesce(closed_at, now()) END,
                    updated_at = now()
                WHERE organization_id = $1 AND id = ANY($2)
                """,
                organizationId,
                ids,
                ErasedText);
            await inquiry.ExecuteNonQueryAsync(cancellationToken);
        }

        // Complaints the customer filed (task TRUST-1): the words and the attached photos go; the category, the outcome and
        // the dates stay as the platform's record. The account link clears when the account row goes.
        await using (var complaints = unitOfWork.Command(
            """
            UPDATE marketplace.complaints SET description = NULL, erased_at = now(), updated_at = now()
            WHERE organization_id = $1 AND customer_account_id = $2 AND erased_at IS NULL
            RETURNING id
            """,
            organizationId,
            accountId))
        {
            var complaintIds = new List<Guid>();
            await using (var reader = await complaints.ExecuteReaderAsync(cancellationToken))
            {
                while (await reader.ReadAsync(cancellationToken))
                {
                    complaintIds.Add(reader.GetGuid(0));
                }
            }

            if (complaintIds.Count > 0)
            {
                await using var photos = unitOfWork.Command(
                    """
                    UPDATE media.media_objects o SET status = 'deleted', updated_at = now()
                    WHERE o.organization_id = $1 AND o.status <> 'deleted'
                      AND o.id IN (SELECT media_id FROM marketplace.complaint_photos WHERE organization_id = $1 AND complaint_id = ANY($2))
                    RETURNING o.id
                    """,
                    organizationId,
                    complaintIds.ToArray());
                await using var photoReader = await photos.ExecuteReaderAsync(cancellationToken);
                while (await photoReader.ReadAsync(cancellationToken))
                {
                    var photoId = photoReader.GetGuid(0);
                    mediaKeys.AddRange(MediaKeys.Objects(organizationId, photoId, MediaService.InquiryPhoto));
                }
            }
        }

        // Chat photos the customer uploaded but never sent (task INQ-2): the uploader's id is the account.
        await using (var unsent = unitOfWork.Command(
            """
            UPDATE media.media_objects o SET status = 'deleted', updated_at = now()
            WHERE o.organization_id = $1 AND o.purpose = 'inquiry_photo' AND o.created_by = $2 AND o.status IN ('pending', 'ready')
              AND NOT EXISTS (SELECT 1 FROM marketplace.inquiry_messages m WHERE m.organization_id = o.organization_id AND m.media_id = o.id)
            RETURNING o.id
            """,
            organizationId,
            accountId))
        await using (var reader = await unsent.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                var unsentId = reader.GetGuid(0);
                mediaKeys.Add(MediaKeys.Incoming(organizationId, unsentId));
                mediaKeys.AddRange(MediaKeys.Objects(organizationId, unsentId, MediaService.InquiryPhoto));
            }
        }

        var people = new List<Guid>();
        await using (var command = unitOfWork.Command(
            """
            SELECT id FROM people.people
            WHERE organization_id = $1 AND user_account_id = $2 AND source = 'inquiry' AND membership_id IS NULL
              AND status NOT IN ('anonymized', 'merged')
            FOR UPDATE
            """,
            organizationId,
            accountId))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                people.Add(reader.GetGuid(0));
            }
        }

        foreach (var personId in people)
        {
            await AnonymizeAsync(unitOfWork, organizationId, personId, cancellationToken);
        }

        return new CustomerErasureResult(inquiries.Count, messages, people.Count, mediaKeys);
    }

    /// <summary>The docs/27 erasure of a person record the inquiry made: no name, no contact, no notes or notification rows.</summary>
    private static async Task AnonymizeAsync(UnitOfWork unitOfWork, Guid organizationId, Guid personId, CancellationToken cancellationToken)
    {
        string[] statements =
        [
            "DELETE FROM people.contact_points WHERE organization_id = $1 AND person_id = $2",
            "DELETE FROM people.person_relationships WHERE organization_id = $1 AND (from_person_id = $2 OR to_person_id = $2)",
            "UPDATE people.duplicate_candidates SET status = 'not_duplicate', updated_at = now(), version = version + 1 WHERE organization_id = $1 AND status = 'open' AND (person_a_id = $2 OR person_b_id = $2)",
            "DELETE FROM people.person_notes WHERE organization_id = $1 AND person_id = $2",
            "DELETE FROM people.person_tags WHERE organization_id = $1 AND person_id = $2",
            "DELETE FROM notifications.preferences WHERE organization_id = $1 AND person_id = $2",
            "DELETE FROM notifications.quiet_hours WHERE organization_id = $1 AND person_id = $2",
            "DELETE FROM notifications.reminder_switches WHERE organization_id = $1 AND person_id = $2",
            "DELETE FROM notifications.preference_versions WHERE organization_id = $1 AND person_id = $2",
            "DELETE FROM notifications.push_subscriptions WHERE organization_id = $1 AND person_id = $2",
            "DELETE FROM notifications.requests WHERE organization_id = $1 AND person_id = $2",
            $"""
            UPDATE people.people
            SET display_name = '{ErasedName}', given_name = NULL, family_name = NULL, birth_date = NULL,
                status = 'anonymized', user_account_id = NULL, membership_id = NULL, updated_at = now(), version = version + 1
            WHERE organization_id = $1 AND id = $2
            """
        ];

        foreach (var sql in statements)
        {
            await using var command = unitOfWork.Command(sql, organizationId, personId);
            await command.ExecuteNonQueryAsync(cancellationToken);
        }
    }
}
