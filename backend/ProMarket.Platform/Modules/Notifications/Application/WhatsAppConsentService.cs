using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Identity.PhoneSignIn;
using ProMarket.Platform.Modules.Notifications.Domain;

namespace ProMarket.Platform.Modules.Notifications.Application;

/// <summary>
/// The account's WhatsApp opt-in. <see cref="Available"/>: this environment sends WhatsApp (else the apps hide the
/// switch). <see cref="Granted"/> only for the number the account has verified now; <see cref="PhoneMasked"/> is that
/// number masked (`050-***-4567`), null without a verified phone, which the opt-in needs.
/// </summary>
public sealed record WhatsAppConsentView(bool Available, bool Granted, bool PhoneVerified, string? PhoneMasked, DateTimeOffset? GrantedAt, string TextVersion);

/// <summary>Whether this environment sends WhatsApp notifications (`WHATSAPP_NOTIFICATIONS`, docs/56 section 2.1).</summary>
public sealed record WhatsAppChannelState(bool Enabled);

/// <summary>
/// WhatsApp opt-in and opt-out for one account (docs/56 section 2.1): WhatsApp requires the person's opt-in before a
/// business sends them templates. A customer opts in on the contact form or in their notification settings, a
/// professional in the console's notification settings; one switch per account, for every business. Each change is
/// stored with its time, source and wording version (`whatsapp_consent_events`) as proof.
/// </summary>
public interface IWhatsAppConsentService
{
    Task<WhatsAppConsentView> GetAsync(AccountSnapshot account, CancellationToken cancellationToken);

    /// <summary>
    /// <paramref name="source"/>: `customer_settings` or `console_settings`. Opting in needs a verified phone
    /// (400 `whatsapp.phone_required`).
    /// </summary>
    Task<WhatsAppConsentView> SetAsync(AccountSnapshot account, bool granted, string? source, CancellationToken cancellationToken);
}

public sealed class WhatsAppConsentService(IDataSourceProvider dataSources, WhatsAppChannelState channel, TimeProvider? clock = null) : IWhatsAppConsentService
{
    private static readonly string[] SettingsSources = ["customer_settings", "console_settings"];

    public async Task<WhatsAppConsentView> GetAsync(AccountSnapshot account, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, account.UserAccountId, null, cancellationToken);
        return await WhatsAppConsents.ReadAsync(unitOfWork, account.UserAccountId, channel.Enabled, cancellationToken);
    }

    public async Task<WhatsAppConsentView> SetAsync(AccountSnapshot account, bool granted, string? source, CancellationToken cancellationToken)
    {
        if (source is null || !SettingsSources.Contains(source, StringComparer.Ordinal))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "whatsapp.source_invalid", "Use customer_settings or console_settings.", "source");
        }

        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, account.UserAccountId, null, cancellationToken);
        var now = (clock ?? TimeProvider.System).GetUtcNow();
        if (granted)
        {
            if (!await WhatsAppConsents.GrantAsync(unitOfWork, account.UserAccountId, source, now, cancellationToken))
            {
                throw new DomainRuleViolationException(ViolationKind.Validation, "whatsapp.phone_required", "Verify a mobile number before turning on WhatsApp messages.", "granted");
            }
        }
        else
        {
            await WhatsAppConsents.WithdrawAsync(unitOfWork, account.UserAccountId, source, now, cancellationToken);
        }

        var view = await WhatsAppConsents.ReadAsync(unitOfWork, account.UserAccountId, channel.Enabled, cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return view;
    }
}

/// <summary>The consent rows, for the service above and for the contact form (inside the inquiry's transaction).</summary>
public static class WhatsAppConsents
{
    /// <summary>Opts the account in for its verified phone. False (and nothing written) without one.</summary>
    public static async Task<bool> GrantAsync(UnitOfWork unitOfWork, Guid accountId, string source, DateTimeOffset now, CancellationToken cancellationToken)
    {
        string? phone;
        await using (var command = unitOfWork.Command(
            "SELECT phone_e164 FROM identity.user_accounts WHERE id = $1 AND phone_verified_at IS NOT NULL", accountId))
        {
            phone = await command.ExecuteScalarAsync(cancellationToken) as string;
        }

        if (phone is null)
        {
            return false;
        }

        await using (var upsert = unitOfWork.Command(
            """
            INSERT INTO notifications.whatsapp_consents (user_account_id, phone_e164, state, source, text_version, granted_at, withdrawn_at, updated_at)
            VALUES ($1, $2, 'granted', $3, $4, $5, NULL, $5)
            ON CONFLICT (user_account_id) DO UPDATE SET phone_e164 = $2, state = 'granted', source = $3, text_version = $4,
                granted_at = $5, withdrawn_at = NULL, updated_at = $5
            WHERE notifications.whatsapp_consents.state <> 'granted' OR notifications.whatsapp_consents.phone_e164 <> $2
            """,
            accountId, phone, source, WhatsAppConsentText.Version, now))
        {
            if (await upsert.ExecuteNonQueryAsync(cancellationToken) == 0)
            {
                // Already in for this number: no new event.
                return true;
            }
        }

        await EventAsync(unitOfWork, accountId, phone, "granted", source, now, cancellationToken);
        return true;
    }

    public static async Task WithdrawAsync(UnitOfWork unitOfWork, Guid accountId, string source, DateTimeOffset now, CancellationToken cancellationToken)
    {
        await using var update = unitOfWork.Command(
            """
            UPDATE notifications.whatsapp_consents SET state = 'withdrawn', source = $2, withdrawn_at = $3, updated_at = $3
            WHERE user_account_id = $1 AND state = 'granted'
            RETURNING phone_e164
            """,
            accountId, source, now);
        if (await update.ExecuteScalarAsync(cancellationToken) is string phone)
        {
            await EventAsync(unitOfWork, accountId, phone, "withdrawn", source, now, cancellationToken);
        }
    }

    public static async Task EventAsync(UnitOfWork unitOfWork, Guid accountId, string phone, string state, string source, DateTimeOffset now, CancellationToken cancellationToken)
    {
        await using var insert = unitOfWork.Command(
            """
            INSERT INTO notifications.whatsapp_consent_events (id, user_account_id, phone_e164, state, source, text_version, occurred_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            """,
            Guid.CreateVersion7(), accountId, phone, state, source, WhatsAppConsentText.Version, now);
        await insert.ExecuteNonQueryAsync(cancellationToken);
    }

    public static async Task<WhatsAppConsentView> ReadAsync(UnitOfWork unitOfWork, Guid accountId, bool available, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            """
            SELECT a.phone_e164, a.phone_verified_at IS NOT NULL,
                   coalesce(c.state = 'granted' AND c.phone_e164 = a.phone_e164 AND a.phone_verified_at IS NOT NULL, false), c.granted_at
            FROM identity.user_accounts a
            LEFT JOIN notifications.whatsapp_consents c ON c.user_account_id = a.id
            WHERE a.id = $1
            """,
            accountId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
        {
            return new WhatsAppConsentView(available, false, false, null, null, WhatsAppConsentText.Version);
        }

        var verified = reader.GetBoolean(1);
        var granted = reader.GetBoolean(2);
        return new WhatsAppConsentView(
            available,
            granted,
            verified,
            verified && !await reader.IsDBNullAsync(0, cancellationToken) ? IsraeliMobile.Mask(reader.GetString(0)) : null,
            granted ? await reader.GetFieldValueAsync<DateTimeOffset>(3, cancellationToken) : null,
            WhatsAppConsentText.Version);
    }
}
