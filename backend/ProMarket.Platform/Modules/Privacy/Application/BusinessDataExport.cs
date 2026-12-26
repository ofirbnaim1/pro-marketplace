using System.Text.Json.Nodes;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Media;

namespace ProMarket.Platform.Modules.Privacy.Application;

/// <summary>The owner's copy of the business's data (`GET /organizations/{id}/business/export`, `business.export`, task PRIV-1).</summary>
public interface IBusinessDataExport
{
    Task<JsonObject> ExportAsync(TenantContext tenant, CancellationToken cancellationToken);
}

/// <summary>
/// Everything the business keeps on the platform (docs/legal/data-inventory.md section 4), read as the owner inside
/// the tenant: the page, trades, cities, price lines and pictures, the team, the customers who wrote (rule R-6: name and
/// contact), the inquiries with their chat, the reviews and replies, the review links it sent (label and last four
/// digits, never the hash or token) and the reports it filed. The registration and licence numbers stay encrypted and
/// are not exported; billing has its own screens.
/// </summary>
public sealed class BusinessDataExport(IDataSourceProvider dataSources, TimeProvider clock, IMediaStore? mediaStore = null) : IBusinessDataExport
{
    public const int FormatVersion = 1;

    public async Task<JsonObject> ExportAsync(TenantContext tenant, CancellationToken cancellationToken)
    {
        var org = tenant.OrganizationId;
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, tenant.UserAccountId, org, cancellationToken);

        var export = new JsonObject
        {
            ["format"] = "promarket.business-export",
            ["formatVersion"] = FormatVersion,
            ["exportedAt"] = clock.GetUtcNow()
        };

        (string Key, string Sql)[] parts =
        [
            ("business",
             """
             SELECT jsonb_build_object(
                 'organizationId', o.id, 'slug', o.slug, 'displayName', o.display_name, 'status', o.status, 'createdAt', o.created_at,
                 'about', b.about, 'yearsInBusiness', b.years_in_business, 'published', b.published, 'listed', b.listed,
                 'verificationStatus', b.verification_status, 'verificationSubmittedAt', b.verification_submitted_at,
                 'verificationDecidedAt', b.verification_decided_at, 'verificationNote', b.verification_note,
                 'registrationNumberOnFile', b.registration_number_enc IS NOT NULL, 'licenceNumberOnFile', b.licence_number_enc IS NOT NULL,
                 'updatedAt', b.updated_at)::text
             FROM organizations.organizations o
             LEFT JOIN marketplace.businesses b ON b.organization_id = o.id
             WHERE o.id = $1
             """),
            ("trades",
             "SELECT coalesce(jsonb_agg(t.name_he ORDER BY t.position), '[]')::text FROM marketplace.business_trades bt JOIN marketplace.trades t ON t.id = bt.trade_id WHERE bt.organization_id = $1"),
            ("cities",
             "SELECT coalesce(jsonb_agg(c.name_he ORDER BY c.name_he), '[]')::text FROM marketplace.business_cities bc JOIN marketplace.cities c ON c.id = bc.city_id WHERE bc.organization_id = $1"),
            ("priceLines",
             "SELECT coalesce(jsonb_agg(jsonb_build_object('label', label, 'priceFromIls', price_from_ils, 'priceToIls', price_to_ils) ORDER BY position), '[]')::text FROM marketplace.price_lines WHERE organization_id = $1"),
            ("pictures",
             "SELECT coalesce(jsonb_agg(jsonb_build_object('mediaId', media_id, 'position', position, 'caption', caption) ORDER BY position), '[]')::text FROM marketplace.business_pictures WHERE organization_id = $1"),
            ("team",
             """
             SELECT coalesce(jsonb_agg(jsonb_build_object('name', p.display_name, 'role', m.role, 'status', m.status, 'since', m.created_at) ORDER BY m.created_at), '[]')::text
             FROM organizations.memberships m
             LEFT JOIN people.people p ON p.organization_id = m.organization_id AND p.membership_id = m.id
             WHERE m.organization_id = $1
             """),
            ("customers",
             """
             SELECT coalesce(jsonb_agg(jsonb_build_object(
                 'personId', p.id, 'name', p.display_name, 'status', p.status, 'createdAt', p.created_at,
                 'contacts', (SELECT coalesce(jsonb_agg(jsonb_build_object('type', cp.type, 'value', cp.value) ORDER BY cp.type, cp.value), '[]')
                              FROM people.contact_points cp WHERE cp.organization_id = p.organization_id AND cp.person_id = p.id))
                 ORDER BY p.created_at), '[]')::text
             FROM people.people p
             WHERE p.organization_id = $1
               AND (p.source = 'inquiry' OR EXISTS (SELECT 1 FROM marketplace.inquiries i WHERE i.organization_id = p.organization_id AND i.customer_person_id = p.id))
             """),
            ("inquiries",
             """
             SELECT coalesce(jsonb_agg(jsonb_build_object(
                 'id', i.id, 'customerPersonId', i.customer_person_id, 'trade', t.name_he, 'city', c.name_he,
                 'description', i.description, 'urgency', i.urgency, 'preferredTime', i.preferred_time,
                 'neighbourhood', i.neighbourhood, 'status', i.status, 'createdAt', i.created_at, 'firstReplyAt', i.first_reply_at,
                 'doneAt', i.done_at, 'closedAt', i.closed_at, 'erasedByCustomerAt', i.erased_at, 'chatRemovedAt', i.purged_at,
                 'messages', (
                     SELECT coalesce(jsonb_agg(jsonb_build_object(
                         'author', m.author, 'body', m.body, 'hasPicture', m.media_id IS NOT NULL, 'pictureId', m.media_id,
                         'erased', m.erased_at IS NOT NULL, 'createdAt', m.created_at) ORDER BY m.created_at, m.id), '[]')
                     FROM marketplace.inquiry_messages m WHERE m.organization_id = i.organization_id AND m.inquiry_id = i.id))
                 ORDER BY i.created_at), '[]')::text
             FROM marketplace.inquiries i
             JOIN marketplace.trades t ON t.id = i.trade_id
             JOIN marketplace.cities c ON c.id = i.city_id
             WHERE i.organization_id = $1
             """),
            ("complaints",
             """
             SELECT coalesce(jsonb_agg(jsonb_build_object(
                 'id', c.id, 'inquiryId', c.inquiry_id, 'trade', t.name_he, 'category', c.category, 'description', c.description,
                 'status', c.status, 'photoIds', (SELECT coalesce(jsonb_agg(p.media_id ORDER BY p.position), '[]') FROM marketplace.complaint_photos p WHERE p.organization_id = c.organization_id AND p.complaint_id = c.id),
                 'businessAnswer', c.business_answer, 'businessAnsweredAt', c.business_answered_at, 'answerDueAt', c.business_due_at,
                 'decisionDueAt', c.decision_due_at, 'outcome', c.outcome, 'outcomeNote', c.outcome_note, 'closedAt', c.closed_at,
                 'erased', c.erased_at IS NOT NULL, 'createdAt', c.created_at) ORDER BY c.created_at), '[]')::text
             FROM marketplace.complaints c JOIN marketplace.trades t ON t.id = c.trade_id
             WHERE c.organization_id = $1
             """),
            ("licences",
             """
             SELECT coalesce(jsonb_agg(jsonb_build_object(
                 'id', l.id, 'trade', t.name_he, 'licenceType', l.licence_type, 'numberOnFile', true, 'holderName', l.holder_name,
                 'expiresOn', l.expires_on, 'status', l.status, 'hasPhoto', l.photo_media_id IS NOT NULL, 'decisionNote', l.decision_note,
                 'submittedAt', l.submitted_at, 'decidedAt', l.decided_at) ORDER BY l.submitted_at), '[]')::text
             FROM marketplace.business_licences l JOIN marketplace.trades t ON t.id = l.trade_id
             WHERE l.organization_id = $1
             """),
            ("reviews",
             """
             SELECT coalesce(jsonb_agg(jsonb_build_object(
                 'id', id, 'shownName', coalesce(reviewer_name, 'former customer'), 'source', source,
                 'scoreQuality', score_quality, 'scorePrice', score_price, 'scoreTime', score_time, 'scoreAttitude', score_attitude,
                 'text', text, 'status', status, 'reply', business_reply, 'repliedAt', business_replied_at, 'createdAt', created_at)
                 ORDER BY created_at), '[]')::text
             FROM marketplace.reviews WHERE organization_id = $1
             """),
            ("reviewRequests",
             """
             SELECT coalesce(jsonb_agg(jsonb_build_object(
                 'id', id, 'source', source, 'customerLabel', customer_label, 'phoneLast4', phone_last4,
                 'sentAt', sent_at, 'expiresAt', expires_at, 'usedAt', used_at, 'redactedAt', redacted_at)
                 ORDER BY sent_at), '[]')::text
             FROM marketplace.review_requests WHERE organization_id = $1
             """),
            ("reviewReports",
             """
             SELECT coalesce(jsonb_agg(jsonb_build_object(
                 'reviewId', review_id, 'reason', reason, 'note', note, 'createdAt', created_at, 'decision', decision, 'decidedAt', decided_at)
                 ORDER BY created_at), '[]')::text
             FROM marketplace.review_reports WHERE organization_id = $1 AND reported_by = 'business'
             """)
        ];

        foreach (var (key, sql) in parts)
        {
            export[key] = await CustomerDataExport.JsonAsync(unitOfWork, sql, cancellationToken, org);
        }

        // The exporting owner's own acceptance of the terms and privacy policy (task LEGAL-1): the business signs up as that account.
        export["termsAcceptances"] = await CustomerDataExport.JsonAsync(
            unitOfWork,
            """
            SELECT coalesce(jsonb_agg(jsonb_build_object('version', version, 'contentHash', content_hash, 'app', app, 'reason', reason, 'acceptedAt', accepted_at) ORDER BY accepted_at), '[]')::text
            FROM identity.terms_acceptances WHERE user_account_id = $1
            """,
            cancellationToken,
            tenant.UserAccountId);

        foreach (var inquiry in export["inquiries"]!.AsArray())
        {
            CustomerDataExport.AddPictureLinks(mediaStore, org, inquiry!["messages"]!.AsArray());
        }

        await AuditWriter.WriteAsync(unitOfWork, new AuditEvent(org, "user", tenant.UserAccountId, "business.exported", "organization", org, tenant.CorrelationId), cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return export;
    }
}
