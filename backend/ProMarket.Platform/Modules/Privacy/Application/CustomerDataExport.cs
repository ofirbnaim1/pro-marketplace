using System.Text.Json.Nodes;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Media;

namespace ProMarket.Platform.Modules.Privacy.Application;

/// <summary>A customer's copy of their data (`GET /api/v1/me/export`; privacy policy section 8.1, task PRIV-1).</summary>
public interface ICustomerDataExport
{
    /// <summary>One JSON document; 404 `account.not_provisioned` for an unknown account.</summary>
    Task<JsonObject> ExportAsync(Guid accountId, string correlationId, CancellationToken cancellationToken);
}

/// <summary>
/// Reads what the platform keeps about one account (docs/legal/data-inventory.md section 2): the account, its
/// notification switches and devices, the businesses it is a person of, its inquiries with the whole chat, the
/// reviews it wrote, the reports it filed, the review links it was given or used and the phone sign-in codes sent to it.
/// Never a hash, token, key or another person's contact details. The account's own rows are read as the account
/// (row-level security); the rows kept inside businesses that only the platform role may read across businesses
/// (reviews, reports, review links, business names) as the platform role, by the account's id.
/// </summary>
public sealed class CustomerDataExport(IDataSourceProvider dataSources, TimeProvider clock, IMediaStore? mediaStore = null) : ICustomerDataExport
{
    public const int FormatVersion = 1;

    public async Task<JsonObject> ExportAsync(Guid accountId, string correlationId, CancellationToken cancellationToken)
    {
        var export = new JsonObject
        {
            ["format"] = "promarket.customer-export",
            ["formatVersion"] = FormatVersion,
            ["exportedAt"] = clock.GetUtcNow()
        };

        await using (var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, accountId, null, cancellationToken))
        {
            var account = await JsonAsync(
                unitOfWork,
                """
                SELECT jsonb_build_object(
                    'id', a.id, 'email', a.email, 'emailVerified', a.email_verified, 'displayName', a.display_name,
                    'locale', a.locale, 'phone', a.phone_e164, 'phoneVerifiedAt', a.phone_verified_at, 'status', a.status,
                    'createdAt', a.created_at, 'updatedAt', a.updated_at)::text
                FROM identity.user_accounts a WHERE a.id = $1
                """,
                cancellationToken,
                accountId) ?? throw new DomainRuleViolationException(ViolationKind.NotFound, "account.not_provisioned", "Start a session first.");
            export["account"] = account;
            var phone = account["phone"]?.GetValue<string>();

            export["notificationPreferences"] = await JsonAsync(
                unitOfWork,
                """
                SELECT jsonb_build_object('inquiryRepliesPush', inquiry_replies_push, 'reviewRequestsPush', review_requests_push, 'updatedAt', updated_at)::text
                FROM notifications.account_preferences WHERE user_account_id = $1
                """,
                cancellationToken,
                accountId) ?? new JsonObject { ["inquiryRepliesPush"] = true, ["reviewRequestsPush"] = true, ["updatedAt"] = null };

            export["pushDevices"] = await JsonAsync(
                unitOfWork,
                """
                SELECT coalesce(jsonb_agg(jsonb_build_object('deviceLabel', device_label, 'createdAt', created_at, 'lastSuccessAt', last_success_at) ORDER BY created_at), '[]')::text
                FROM notifications.account_push_subscriptions WHERE user_account_id = $1
                """,
                cancellationToken,
                accountId);

            // The WhatsApp opt-in and its history (M-7, docs/56 section 2.1): what the person agreed to, when and how.
            export["whatsAppConsentEvents"] = await JsonAsync(
                unitOfWork,
                """
                SELECT coalesce(jsonb_agg(jsonb_build_object('state', state, 'source', source, 'textVersion', text_version, 'phone', phone_e164, 'occurredAt', occurred_at) ORDER BY occurred_at), '[]')::text
                FROM notifications.whatsapp_consent_events WHERE user_account_id = $1
                """,
                cancellationToken,
                accountId);

            // The terms and privacy policy the person accepted: which version, when, and from which app (task LEGAL-1).
            export["termsAcceptances"] = await JsonAsync(
                unitOfWork,
                """
                SELECT coalesce(jsonb_agg(jsonb_build_object('version', version, 'contentHash', content_hash, 'app', app, 'reason', reason, 'acceptedAt', accepted_at) ORDER BY accepted_at), '[]')::text
                FROM identity.terms_acceptances WHERE user_account_id = $1
                """,
                cancellationToken,
                accountId);

            export["memberships"] = await JsonAsync(
                unitOfWork,
                """
                SELECT coalesce(jsonb_agg(jsonb_build_object('organizationId', organization_id, 'role', role, 'status', status, 'createdAt', created_at) ORDER BY created_at), '[]')::text
                FROM organizations.memberships WHERE user_account_id = $1
                """,
                cancellationToken,
                accountId);

            export["businessRecords"] = await JsonAsync(
                unitOfWork,
                """
                SELECT coalesce(jsonb_agg(jsonb_build_object('organizationId', organization_id, 'displayName', display_name, 'source', source, 'status', status, 'createdAt', created_at) ORDER BY created_at), '[]')::text
                FROM people.people WHERE user_account_id = $1
                """,
                cancellationToken,
                accountId);

            export["inquiries"] = await JsonAsync(
                unitOfWork,
                """
                SELECT coalesce(jsonb_agg(jsonb_build_object(
                    'id', i.id, 'organizationId', i.organization_id, 'trade', t.name_he, 'city', c.name_he,
                    'description', i.description, 'urgency', i.urgency, 'preferredTime', i.preferred_time,
                    'neighbourhood', i.neighbourhood, 'status', i.status, 'createdAt', i.created_at, 'closedAt', i.closed_at,
                    'messages', (
                        SELECT coalesce(jsonb_agg(jsonb_build_object(
                            'author', m.author, 'body', m.body, 'hasPicture', m.media_id IS NOT NULL, 'pictureId', m.media_id,
                            'erased', m.erased_at IS NOT NULL, 'createdAt', m.created_at) ORDER BY m.created_at, m.id), '[]')
                        FROM marketplace.inquiry_messages m
                        WHERE m.organization_id = i.organization_id AND m.inquiry_id = i.id))
                    ORDER BY i.created_at), '[]')::text
                FROM marketplace.inquiries i
                JOIN marketplace.trades t ON t.id = i.trade_id
                JOIN marketplace.cities c ON c.id = i.city_id
                WHERE i.customer_account_id = $1
                """,
                cancellationToken,
                accountId);

            // Reports about a job (task TRUST-1): the words, the business's answer and the outcome the customer was shown.
            export["complaints"] = await JsonAsync(
                unitOfWork,
                """
                SELECT coalesce(jsonb_agg(jsonb_build_object(
                    'id', c.id, 'organizationId', c.organization_id, 'inquiryId', c.inquiry_id, 'trade', t.name_he,
                    'category', c.category, 'description', c.description, 'status', c.status,
                    'photoIds', (SELECT coalesce(jsonb_agg(p.media_id ORDER BY p.position), '[]') FROM marketplace.complaint_photos p WHERE p.organization_id = c.organization_id AND p.complaint_id = c.id),
                    'businessAnswer', c.business_answer, 'businessAnsweredAt', c.business_answered_at,
                    'outcome', c.outcome, 'outcomeNote', c.outcome_note, 'closedAt', c.closed_at,
                    'erased', c.erased_at IS NOT NULL, 'createdAt', c.created_at) ORDER BY c.created_at), '[]')::text
                FROM marketplace.complaints c
                JOIN marketplace.trades t ON t.id = c.trade_id
                WHERE c.customer_account_id = $1
                """,
                cancellationToken,
                accountId);

            // Saved businesses (task FAV-1): the business ids here, their names in `businesses` below.
            export["favorites"] = await JsonAsync(
                unitOfWork,
                """
                SELECT coalesce(jsonb_agg(jsonb_build_object('organizationId', organization_id, 'savedAt', created_at) ORDER BY created_at), '[]')::text
                FROM marketplace.favorites WHERE user_account_id = $1
                """,
                cancellationToken,
                accountId);

            export["phoneSignInCodes"] = await JsonAsync(
                unitOfWork,
                """
                SELECT coalesce(jsonb_agg(jsonb_build_object('purpose', purpose, 'channel', channel, 'sentAt', created_at, 'usedAt', consumed_at) ORDER BY created_at), '[]')::text
                FROM identity.phone_sign_in_challenges WHERE account_id = $1 OR ($2::text IS NOT NULL AND phone_e164 = $2)
                """,
                cancellationToken,
                accountId,
                phone);

            foreach (var inquiry in export["inquiries"]!.AsArray())
            {
                AddPictureLinks(mediaStore, Guid.Parse(inquiry!["organizationId"]!.GetValue<string>()), inquiry["messages"]!.AsArray());
            }

            await AuditWriter.WriteAsync(unitOfWork, new AuditEvent(null, "user", accountId, "account.exported", "user_account", accountId, correlationId), cancellationToken);
            await unitOfWork.CommitAsync(cancellationToken);
        }

        await using (var platform = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken))
        {
            export["reviews"] = await JsonAsync(
                platform,
                """
                SELECT coalesce(jsonb_agg(jsonb_build_object(
                    'id', id, 'organizationId', organization_id, 'shownName', reviewer_name, 'source', source,
                    'scoreQuality', score_quality, 'scorePrice', score_price, 'scoreTime', score_time, 'scoreAttitude', score_attitude,
                    'text', text, 'status', status, 'businessReply', business_reply, 'businessRepliedAt', business_replied_at,
                    'createdAt', created_at) ORDER BY created_at), '[]')::text
                FROM marketplace.reviews WHERE customer_account_id = $1
                """,
                cancellationToken,
                accountId);

            export["reviewReports"] = await JsonAsync(
                platform,
                """
                SELECT coalesce(jsonb_agg(jsonb_build_object(
                    'organizationId', organization_id, 'reviewId', review_id, 'reason', reason, 'note', note,
                    'createdAt', created_at, 'decision', decision, 'decidedAt', decided_at) ORDER BY created_at), '[]')::text
                FROM marketplace.review_reports WHERE reporter_account_id = $1
                """,
                cancellationToken,
                accountId);

            export["reviewLinks"] = await JsonAsync(
                platform,
                """
                SELECT coalesce(jsonb_agg(jsonb_build_object(
                    'organizationId', q.organization_id, 'source', q.source, 'inquiryId', q.inquiry_id,
                    'sentAt', q.sent_at, 'expiresAt', q.expires_at, 'usedAt', q.used_at) ORDER BY q.sent_at), '[]')::text
                FROM marketplace.review_requests q
                WHERE q.customer_account_id = $1
                   OR EXISTS (SELECT 1 FROM marketplace.reviews r
                              WHERE r.organization_id = q.organization_id AND r.request_id = q.id AND r.customer_account_id = $1)
                """,
                cancellationToken,
                accountId);

            // The names of the businesses the document mentions.
            var ids = new HashSet<Guid>();
            foreach (var key in new[] { "memberships", "businessRecords", "inquiries", "complaints", "reviews", "reviewReports", "reviewLinks", "favorites" })
            {
                foreach (var item in export[key]!.AsArray())
                {
                    ids.Add(Guid.Parse(item!["organizationId"]!.GetValue<string>()));
                }
            }

            export["businesses"] = await JsonAsync(
                platform,
                """
                SELECT coalesce(jsonb_agg(jsonb_build_object('organizationId', id, 'displayName', display_name, 'slug', slug) ORDER BY display_name), '[]')::text
                FROM organizations.organizations WHERE id = ANY($1)
                """,
                cancellationToken,
                ids.ToArray());
            await platform.CommitAsync(cancellationToken);
        }

        return export;
    }

    /// <summary>
    /// Chat photos in an export (task INQ-2): each message with a picture gets a signed link to the full-size photo,
    /// valid for <see cref="MediaKeys.UrlLifetime"/> (null where storage is off). The file says so in `pictureLinkValidUntil`
    /// on each message, so the reader knows to save the photos soon.
    /// </summary>
    internal static void AddPictureLinks(IMediaStore? store, Guid organizationId, JsonArray messages)
    {
        foreach (var message in messages)
        {
            if (message?["pictureId"]?.GetValue<string>() is { } id && Guid.TryParse(id, out var mediaId))
            {
                message["pictureUrl"] = store is { Available: true }
                    ? store.PresignGet(MediaKeys.Large(organizationId, mediaId), MediaKeys.UrlLifetime).ToString()
                    : null;
                message["pictureLinkValidUntil"] = store is { Available: true } ? DateTimeOffset.UtcNow.Add(MediaKeys.UrlLifetime) : null;
            }
        }
    }

    /// <summary>One JSON value from a statement that answers one text column, or null for no row.</summary>
    internal static async Task<JsonNode?> JsonAsync(UnitOfWork unitOfWork, string sql, CancellationToken cancellationToken, params object?[] parameters)
    {
        await using var command = unitOfWork.Command(sql, parameters);
        return await command.ExecuteScalarAsync(cancellationToken) is string json ? JsonNode.Parse(json) : null;
    }
}
