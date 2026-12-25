using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Notifications.Domain;
using ProMarket.Platform.Modules.Notifications.Infrastructure;

namespace ProMarket.Platform.Modules.Notifications.Application;

/// <summary>What one WhatsApp pass did: lines routed, skipped by the router, and lines sent or not.</summary>
public sealed record WhatsAppRun(int Routed, int Skipped, int Accepted, int Retried, int Dead, int RateLimited);

/// <summary>
/// The WhatsApp part of `notifications.deliver` (docs/56 section 2.1), run before push by
/// <see cref="NotificationDeliveryJob"/> as the platform role.
/// <list type="number">
///   <item>Route: each marketplace request (<see cref="WhatsAppTemplates.Kinds"/>) of the last two days gets one
///   `whatsapp` line: skipped without a verified phone (`undeliverable`) or without the person's opt-in for that
///   number (`no_consent`), else queued, until quiet hours end if they are on.</item>
///   <item>Send: due lines are claimed, checked again (consent, limits), recorded in `whatsapp_messages` and handed to
///   the sender. Accepted lines keep Meta's id for the status webhook; a busy Meta is retried after 1 minute, 10
///   minutes and 1 hour; anything else is dead.</item>
/// </list>
/// Idempotent: one line per request and channel; a claimed line is never claimed again, and a line left in
/// `sending` by a worker that died is closed as `unknown_outcome`, never sent a second time (at most once: a second
/// copy would be billed and read twice). Push waits for the WhatsApp line and is skipped as `other_channel` once
/// WhatsApp took the notice; when WhatsApp is skipped, dead or reported failed, push goes as before.
/// </summary>
public sealed class WhatsAppDelivery(IDataSourceProvider dataSources, TimeProvider clock, IWhatsAppSender sender, WhatsAppLimits limits)
{
    private const int BatchSize = 500;
    private const int SendBatchSize = 50;
    private static readonly TimeSpan[] Backoff = [TimeSpan.FromMinutes(1), TimeSpan.FromMinutes(10), TimeSpan.FromHours(1)];

    public async Task<WhatsAppRun> RunAsync(ISet<string> unknownTimeZones, CancellationToken cancellationToken)
    {
        var (routed, skipped) = await RouteAsync(unknownTimeZones, cancellationToken);
        await CloseStaleAsync(cancellationToken);
        var (accepted, retried, dead, limited) = await SendAsync(cancellationToken);
        return new WhatsAppRun(routed, skipped, accepted, retried, dead, limited);
    }

    private async Task<(int Routed, int Skipped)> RouteAsync(ISet<string> unknownTimeZones, CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        var pending = new List<(Guid Organization, Guid Request, string Kind, string Zone, bool Phone, bool Consent, QuietWindow Quiet)>();
        await using (var command = unitOfWork.Command(
            """
            SELECT r.organization_id, r.id, r.kind, o.time_zone,
                   coalesce(ua.phone_e164 IS NOT NULL AND ua.phone_verified_at IS NOT NULL, false),
                   coalesce(wc.state = 'granted' AND wc.phone_e164 = ua.phone_e164, false),
                   coalesce(q.starts_local, st.quiet_starts_local, '22:00'), coalesce(q.ends_local, st.quiet_ends_local, '08:00')
            FROM notifications.requests r
            JOIN organizations.organizations o ON o.id = r.organization_id
            LEFT JOIN people.people pp ON pp.organization_id = r.organization_id AND pp.id = r.person_id
            LEFT JOIN organizations.memberships m ON m.organization_id = pp.organization_id AND m.id = pp.membership_id
            LEFT JOIN identity.user_accounts ua ON ua.id = coalesce(pp.user_account_id, m.user_account_id)
            LEFT JOIN notifications.whatsapp_consents wc ON wc.user_account_id = ua.id
            LEFT JOIN notifications.quiet_hours q ON q.organization_id = r.organization_id AND q.person_id = r.person_id
            LEFT JOIN notifications.studio_settings st ON st.organization_id = r.organization_id
            WHERE r.created_at > $1 AND r.kind = ANY($3)
              AND NOT EXISTS (SELECT 1 FROM notifications.deliveries d
                              WHERE d.organization_id = r.organization_id AND d.request_id = r.id AND d.channel = 'whatsapp')
            ORDER BY r.created_at
            LIMIT $2
            """,
            now.AddDays(-2), BatchSize, WhatsAppTemplates.Kinds.ToArray()))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                pending.Add((reader.GetGuid(0), reader.GetGuid(1), reader.GetString(2), reader.GetString(3), reader.GetBoolean(4), reader.GetBoolean(5),
                    new QuietWindow(await reader.GetFieldValueAsync<TimeOnly>(6, cancellationToken), await reader.GetFieldValueAsync<TimeOnly>(7, cancellationToken))));
            }
        }

        var skipped = 0;
        foreach (var request in pending)
        {
            if (!TimeZoneInfo.TryFindSystemTimeZoneById(request.Zone, out var zone))
            {
                unknownTimeZones.Add(request.Zone);
                zone = TimeZoneInfo.Utc;
            }

            var decision = WhatsAppRouter.Route(new WhatsAppRouteInput(request.Kind, request.Phone, request.Consent, request.Quiet, TimeZoneInfo.ConvertTime(now, zone).DateTime));
            DateTimeOffset? next = null;
            if (decision.Status == "queued")
            {
                next = decision.NotBeforeLocal is { } local ? LocalTime.ToInstant(DateOnly.FromDateTime(local), TimeOnly.FromDateTime(local), zone) : now;
            }
            else
            {
                skipped++;
            }

            await ExecuteAsync(
                unitOfWork,
                """
                INSERT INTO notifications.deliveries (organization_id, id, request_id, channel, status, skip_reason, next_attempt_at, created_at, updated_at)
                VALUES ($1, $2, $3, 'whatsapp', $4, $5, $6, $7, $7)
                ON CONFLICT (organization_id, request_id, channel) DO NOTHING
                """,
                cancellationToken,
                request.Organization, Guid.CreateVersion7(), request.Request, decision.Status, decision.SkipReason, next, now);
        }

        await unitOfWork.CommitAsync(cancellationToken);
        return (pending.Count, skipped);
    }

    /// <summary>
    /// A line a dead worker left in `sending`: it may have gone, so it is closed, never sent again. Also drops message
    /// records older than 90 days.
    /// </summary>
    private async Task CloseStaleAsync(CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        await ExecuteAsync(
            unitOfWork,
            """
            WITH stale AS (
                UPDATE notifications.deliveries SET status = 'dead', last_error_code = 'unknown_outcome', next_attempt_at = NULL, updated_at = $1
                WHERE channel = 'whatsapp' AND status = 'sending' AND updated_at <= $1 - interval '10 minutes'
                RETURNING organization_id, id)
            UPDATE notifications.whatsapp_messages w SET status = 'failed', error_code = 'unknown_outcome', status_at = $1
            FROM stale WHERE w.organization_id = stale.organization_id AND w.delivery_id = stale.id AND w.status = 'sending'
            """,
            cancellationToken,
            now);
        // Retention (docs/legal/data-inventory.md): the message records go after 90 days, as the delivery lines do.
        await ExecuteAsync(unitOfWork, "DELETE FROM notifications.whatsapp_messages WHERE created_at < $1 - interval '90 days'", cancellationToken, now);
        await unitOfWork.CommitAsync(cancellationToken);
    }

    private async Task<(int Accepted, int Retried, int Dead, int Limited)> SendAsync(CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        var claimed = new List<(Guid Organization, Guid Id, Guid Request, int Attempts)>();
        await using (var claim = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken))
        {
            await using (var command = claim.Command(
                """
                UPDATE notifications.deliveries d
                SET status = 'sending', attempts = d.attempts + 1, updated_at = $1
                FROM (
                    SELECT organization_id, id FROM notifications.deliveries
                    WHERE channel = 'whatsapp' AND status IN ('queued', 'retry_scheduled') AND next_attempt_at <= $1
                    ORDER BY next_attempt_at
                    LIMIT $2
                    FOR UPDATE SKIP LOCKED
                ) due
                WHERE d.organization_id = due.organization_id AND d.id = due.id
                RETURNING d.organization_id, d.id, d.request_id, d.attempts
                """,
                now, SendBatchSize))
            await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
            {
                while (await reader.ReadAsync(cancellationToken))
                {
                    claimed.Add((reader.GetGuid(0), reader.GetGuid(1), reader.GetGuid(2), reader.GetInt32(3)));
                }
            }

            await claim.CommitAsync(cancellationToken);
        }

        int accepted = 0, retried = 0, dead = 0, limited = 0;
        foreach (var line in claimed)
        {
            var prepared = await PrepareAsync(line.Organization, line.Id, line.Request, now, cancellationToken);
            if (prepared.Message is not { } message)
            {
                limited += prepared.SkipReason == "rate_limited" ? 1 : 0;
                continue;
            }

            var result = await sender.SendAsync(message, cancellationToken);

            await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
            string? action;
            if (result.Outcome == WhatsAppSendOutcome.Accepted)
            {
                await ExecuteAsync(unitOfWork,
                    "UPDATE notifications.whatsapp_messages SET wamid = $3, status = 'sent', status_at = $4 WHERE organization_id = $1 AND delivery_id = $2",
                    cancellationToken, line.Organization, line.Id, Truncate(result.MessageId, 200), now);
                await SetAsync(unitOfWork, line.Organization, line.Id, "accepted", null, null, now, cancellationToken, Truncate(result.MessageId, 200));
                action = "notification.sent";
                accepted++;
            }
            else
            {
                await ExecuteAsync(unitOfWork,
                    "UPDATE notifications.whatsapp_messages SET status = 'failed', error_code = $3, status_at = $4 WHERE organization_id = $1 AND delivery_id = $2",
                    cancellationToken, line.Organization, line.Id, Truncate(result.ErrorCode, 60), now);
                if (result.Outcome == WhatsAppSendOutcome.Retry && line.Attempts <= Backoff.Length)
                {
                    await SetAsync(unitOfWork, line.Organization, line.Id, "retry_scheduled", now + Backoff[line.Attempts - 1], result.ErrorCode ?? "unreachable", now, cancellationToken);
                    action = null;
                    retried++;
                }
                else
                {
                    await SetAsync(unitOfWork, line.Organization, line.Id, "dead", null, result.ErrorCode ?? "unreachable", now, cancellationToken);
                    action = "notification.failed";
                    dead++;
                }
            }

            if (action is not null)
            {
                // Kind, channel, template and ids; never the number or the words (docs/30 section 10).
                await AuditWriter.WriteAsync(
                    unitOfWork,
                    new AuditEvent(line.Organization, "system", null, action, "notification_delivery", line.Id, $"deliver-{line.Id}",
                        new { kind = prepared.Kind, channel = WhatsAppRouter.Channel, template = message.Template, requestId = line.Request, attempts = line.Attempts, error = result.ErrorCode }),
                    cancellationToken);
            }

            await unitOfWork.CommitAsync(cancellationToken);
        }

        return (accepted, retried, dead, limited);
    }

    /// <summary>
    /// Checks the line once more (the person may have withdrawn since it was queued, a cap may be reached) and builds
    /// the template; records the message as `sending` in the same transaction, so the caps count it at once.
    /// </summary>
    private async Task<(WhatsAppTemplateMessage? Message, string Kind, string? SkipReason)> PrepareAsync(Guid organizationId, Guid deliveryId, Guid requestId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        string kind;
        Guid? account = null;
        string? phone = null;
        bool consented;
        string businessName, businessSlug;
        string? trade, city;
        Guid inquiryId;
        await using (var command = unitOfWork.Command(
            """
            SELECT r.kind, ua.id, ua.phone_e164,
                   coalesce(ua.phone_verified_at IS NOT NULL AND wc.state = 'granted' AND wc.phone_e164 = ua.phone_e164, false),
                   o.display_name, o.slug, t.name_he, c.name_he, coalesce((r.data ->> 'inquiryId')::uuid, r.subject_id)
            FROM notifications.requests r
            JOIN organizations.organizations o ON o.id = r.organization_id
            LEFT JOIN people.people pp ON pp.organization_id = r.organization_id AND pp.id = r.person_id
            LEFT JOIN organizations.memberships m ON m.organization_id = pp.organization_id AND m.id = pp.membership_id
            LEFT JOIN identity.user_accounts ua ON ua.id = coalesce(pp.user_account_id, m.user_account_id)
            LEFT JOIN notifications.whatsapp_consents wc ON wc.user_account_id = ua.id
            LEFT JOIN marketplace.inquiries i ON i.organization_id = r.organization_id AND i.id = coalesce((r.data ->> 'inquiryId')::uuid, r.subject_id)
            LEFT JOIN marketplace.trades t ON t.id = i.trade_id
            LEFT JOIN marketplace.cities c ON c.id = i.city_id
            WHERE r.organization_id = $1 AND r.id = $2
            """,
            organizationId, requestId))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            if (!await reader.ReadAsync(cancellationToken))
            {
                return (null, "", null);
            }

            kind = reader.GetString(0);
            if (!await reader.IsDBNullAsync(1, cancellationToken))
            {
                account = reader.GetGuid(1);
            }

            phone = await reader.IsDBNullAsync(2, cancellationToken) ? null : reader.GetString(2);
            consented = reader.GetBoolean(3);
            businessName = reader.GetString(4);
            businessSlug = reader.GetString(5);
            trade = await reader.IsDBNullAsync(6, cancellationToken) ? null : reader.GetString(6);
            city = await reader.IsDBNullAsync(7, cancellationToken) ? null : reader.GetString(7);
            inquiryId = reader.GetGuid(8);
        }

        var template = WhatsAppTemplates.Find(kind);
        string? skip = null;
        if (template is null || account is null || phone is null)
        {
            skip = "undeliverable";
        }
        else if (!consented)
        {
            skip = "no_consent";
        }
        if (skip is null)
        {
            await using var counts = unitOfWork.Command(
                """
                SELECT count(*) FILTER (WHERE user_account_id = $1 AND created_at > $2 - interval '1 hour')::int,
                       count(*) FILTER (WHERE user_account_id = $1)::int,
                       count(*)::int
                FROM notifications.whatsapp_messages WHERE created_at > $2 - interval '1 day' AND NOT (organization_id = $3 AND delivery_id = $4)
                """,
                account, now, organizationId, deliveryId);
            await using var reader = await counts.ExecuteReaderAsync(cancellationToken);
            await reader.ReadAsync(cancellationToken);
            if (!limits.Allows(reader.GetInt32(0), reader.GetInt32(1), reader.GetInt32(2)))
            {
                skip = "rate_limited";
            }
        }

        if (skip is not null)
        {
            await ExecuteAsync(unitOfWork,
                "UPDATE notifications.deliveries SET status = 'skipped', skip_reason = $3, next_attempt_at = NULL, updated_at = $4 WHERE organization_id = $1 AND id = $2",
                cancellationToken, organizationId, deliveryId, skip, now);
            await unitOfWork.CommitAsync(cancellationToken);
            return (null, kind, skip);
        }

        var values = template!.Variables.Select(v => WhatsAppTemplates.Parameter(v switch
        {
            "business.name" => businessName,
            "trade.name" => trade,
            "city.name" => city,
            _ => null
        })).ToList();
        await ExecuteAsync(unitOfWork,
            """
            INSERT INTO notifications.whatsapp_messages (organization_id, delivery_id, user_account_id, template, status, created_at, status_at)
            VALUES ($1, $2, $3, $4, 'sending', $5, $5)
            ON CONFLICT (organization_id, delivery_id) DO UPDATE SET status = 'sending', error_code = NULL, status_at = $5
            """,
            cancellationToken, organizationId, deliveryId, account, template.Name, now);
        await unitOfWork.CommitAsync(cancellationToken);
        return (new WhatsAppTemplateMessage(phone!, template.Name, WhatsAppTemplates.Language, values, WhatsAppTemplates.ButtonSuffix(template, businessSlug, inquiryId)), kind, null);
    }

    private static Task SetAsync(UnitOfWork unitOfWork, Guid organizationId, Guid id, string status, DateTimeOffset? next, string? error, DateTimeOffset now, CancellationToken cancellationToken, string? providerId = null) =>
        ExecuteAsync(unitOfWork,
            """
            UPDATE notifications.deliveries SET status = $3, next_attempt_at = $4, last_error_code = $5, provider_message_id = coalesce($6, provider_message_id), updated_at = $7
            WHERE organization_id = $1 AND id = $2
            """,
            cancellationToken, organizationId, id, status, next, Truncate(error, 60), providerId, now);

    private static string? Truncate(string? value, int max) => value is null || value.Length <= max ? value : value[..max];

    private static async Task ExecuteAsync(UnitOfWork unitOfWork, string sql, CancellationToken cancellationToken, params object?[] parameters)
    {
        await using var command = unitOfWork.Command(sql, parameters);
        await command.ExecuteNonQueryAsync(cancellationToken);
    }
}
