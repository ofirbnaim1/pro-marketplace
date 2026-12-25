using System.Globalization;
using System.Security.Cryptography;
using Npgsql;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.RateLimits;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Audit;

namespace ProMarket.Platform.Modules.Identity.PhoneSignIn;

/// <summary>A code was sent: what the code screen shows. Never the code, never whether the phone has an account.</summary>
public sealed record PhoneChallengeView(Guid ChallengeId, string MaskedPhone, string Channel, DateTimeOffset ExpiresAt, int ResendAfterSeconds, int CodeLength);

/// <summary>A right code: the account it signs in to (made now when <paramref name="AccountCreated"/>), or the account it was added to.</summary>
public sealed record PhoneVerified(Guid AccountId, string PhoneE164, bool AccountCreated);

/// <summary>
/// Phone sign-in by a one-time code (docs/56 section 3, decision D-2: the code goes by WhatsApp). The same two steps
/// sign a person in (no account needed: the first right code makes one) and add a verified phone to a signed-in
/// account. Tokens are not made here: the API's <c>IPhoneSessionIssuer</c> does that after <see cref="VerifyAsync"/>.
/// </summary>
public interface IPhoneSignInService
{
    /// <summary>
    /// Sends a new code to <paramref name="phone"/>. Limits: per address and per phone per hour (429 `rate_limited`),
    /// and one code a minute per phone (429 `phone_sign_in.resend_too_soon`). A new code replaces the earlier one.
    /// <paramref name="linkAccountId"/> set means a signed-in account is adding this phone.
    /// </summary>
    Task<PhoneChallengeView> StartAsync(string? phone, string? clientAddress, Guid? linkAccountId, string correlationId, CancellationToken cancellationToken);

    /// <summary>
    /// Checks the code. Wrong: 400 `phone_sign_in.code_mismatch` and one try fewer; the last wrong try ends the code
    /// (429 `phone_sign_in.too_many_attempts`). Expired, used or replaced: 400 `phone_sign_in.code_expired`.
    /// </summary>
    Task<PhoneVerified> VerifyAsync(Guid challengeId, string? code, string? clientAddress, Guid? linkAccountId, string correlationId, CancellationToken cancellationToken);

    /// <summary>Links the sign-in (token issuer and subject) to the account, once. A no-op when it is already linked.</summary>
    Task LinkSignInAsync(Guid accountId, string issuer, string subject, CancellationToken cancellationToken);
}

public sealed class PhoneSignInService(
    IDataSourceProvider dataSources,
    IClientRateLimiter limiter,
    IOneTimeCodeSender sender,
    PhoneSignInKey key,
    PhoneSignInSettings settings) : IPhoneSignInService
{
    private const string UniqueViolation = "23505";
    private const string SignInPurpose = "sign_in";
    private const string LinkPurpose = "link";

    public async Task<PhoneChallengeView> StartAsync(string? phone, string? clientAddress, Guid? linkAccountId, string correlationId, CancellationToken cancellationToken)
    {
        var e164 = IsraeliMobile.Normalize(phone);
        var secret = await RequireKeyAsync(cancellationToken);

        // Counted before anything is sent, so refused tries count too. The counters keep a hash, never the number.
        if (clientAddress is not null)
        {
            await limiter.HitAsync("phone.start.ip", clientAddress, settings.SendsPerIpPerHour, cancellationToken);
        }

        await limiter.HitAsync("phone.start.phone", e164, settings.SendsPerPhonePerHour, cancellationToken);

        var purpose = linkAccountId is null ? SignInPurpose : LinkPurpose;
        var challengeId = Guid.CreateVersion7();
        var code = RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6", CultureInfo.InvariantCulture);
        DateTimeOffset expiresAt;

        await using (var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, linkAccountId, null, cancellationToken))
        {
            // Codes live a day at most (docs/56 section 4).
            await using (var prune = unitOfWork.Command("DELETE FROM identity.phone_sign_in_challenges WHERE created_at < now() - interval '1 day'"))
            {
                await prune.ExecuteNonQueryAsync(cancellationToken);
            }

            // One code a minute per phone and purpose; the answer says when the next one may be asked for.
            await using (var last = unitOfWork.Command(
                """
                SELECT extract(epoch FROM created_at + make_interval(secs => $3) - now())
                FROM identity.phone_sign_in_challenges
                WHERE phone_e164 = $1 AND purpose = $2 AND created_at > now() - make_interval(secs => $3)
                ORDER BY created_at DESC LIMIT 1
                """,
                e164, purpose, (double)settings.ResendCooldownSeconds))
            {
                if (await last.ExecuteScalarAsync(cancellationToken) is { } remaining and not DBNull)
                {
                    var wait = Convert.ToDouble(remaining, CultureInfo.InvariantCulture);
                    throw new DomainRuleViolationException(ViolationKind.TooManyRequests, "phone_sign_in.resend_too_soon", "Wait a moment before asking for another code.")
                    {
                        RetryAfter = TimeSpan.FromSeconds(Math.Max(1, Math.Ceiling(wait)))
                    };
                }
            }

            // SEC-1 F-5: the day's ceilings per phone, across purposes and addresses (rows live a day, so the table is
            // the rolling 24 hours). Codes sent, and wrong codes typed into any of them.
            await RequireUnderDailyLimitsAsync(unitOfWork, e164, cancellationToken);

            await using (var supersede = unitOfWork.Command(
                """
                UPDATE identity.phone_sign_in_challenges SET superseded_at = now()
                WHERE phone_e164 = $1 AND purpose = $2 AND consumed_at IS NULL AND superseded_at IS NULL
                """,
                e164, purpose))
            {
                await supersede.ExecuteNonQueryAsync(cancellationToken);
            }

            await using (var insert = unitOfWork.Command(
                """
                INSERT INTO identity.phone_sign_in_challenges
                    (id, phone_e164, purpose, account_id, code_hash, channel, created_at, expires_at, attempts, max_attempts)
                VALUES ($1, $2, $3, $4, $5, $6, now(), now() + make_interval(secs => $7), 0, $8)
                RETURNING expires_at
                """,
                challengeId, e164, purpose, linkAccountId, PhoneSignInKey.HashCode(secret, challengeId, code), sender.Channel,
                (double)settings.CodeLifetimeSeconds, settings.MaxAttempts))
            {
                await using var reader = await insert.ExecuteReaderAsync(cancellationToken);
                await reader.ReadAsync(cancellationToken);
                expiresAt = await reader.GetFieldValueAsync<DateTimeOffset>(0, cancellationToken);
            }

            await AuditWriter.WriteAsync(
                unitOfWork,
                new AuditEvent(null, linkAccountId is null ? "system" : "user", linkAccountId, "phone_sign_in.code_sent", "phone_sign_in_challenge", challengeId, correlationId,
                    new { purpose, channel = sender.Channel }),
                cancellationToken);
            await unitOfWork.CommitAsync(cancellationToken);
        }

        try
        {
            await sender.SendAsync(new OneTimeCodeMessage(e164, code, expiresAt, "he-IL"), cancellationToken);
        }
        catch (OneTimeCodeDeliveryException)
        {
            // Not sent: the row goes, so it neither blocks a new try for a minute nor can be guessed at.
            await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, linkAccountId, null, CancellationToken.None);
            await using (var remove = unitOfWork.Command("DELETE FROM identity.phone_sign_in_challenges WHERE id = $1", challengeId))
            {
                await remove.ExecuteNonQueryAsync(CancellationToken.None);
            }

            await AuditWriter.WriteAsync(
                unitOfWork,
                new AuditEvent(null, "system", null, "phone_sign_in.delivery_failed", "phone_sign_in_challenge", challengeId, correlationId, new { channel = sender.Channel }),
                CancellationToken.None);
            await unitOfWork.CommitAsync(CancellationToken.None);
            throw new DomainRuleViolationException(ViolationKind.ServiceUnavailable, "phone_sign_in.delivery_failed", "We couldn't send the code. Try again.");
        }

        return new PhoneChallengeView(challengeId, IsraeliMobile.Mask(e164), sender.Channel, expiresAt, settings.ResendCooldownSeconds, PhoneSignInSettings.CodeLength);
    }

    public async Task<PhoneVerified> VerifyAsync(Guid challengeId, string? code, string? clientAddress, Guid? linkAccountId, string correlationId, CancellationToken cancellationToken)
    {
        var typed = (code ?? string.Empty).Trim();
        if (typed.Length != PhoneSignInSettings.CodeLength || !typed.All(char.IsAsciiDigit))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "phone_sign_in.code_invalid", "The code is six digits.", "code");
        }

        var secret = await RequireKeyAsync(cancellationToken);
        if (clientAddress is not null)
        {
            await limiter.HitAsync("phone.verify.ip", clientAddress, settings.VerifiesPerIpPerHour, cancellationToken);
        }

        string e164;
        await using (var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, linkAccountId, null, cancellationToken))
        {
            Challenge? challenge;
            await using (var read = unitOfWork.Command(
                """
                SELECT phone_e164, purpose, account_id, code_hash, attempts, max_attempts,
                       consumed_at IS NULL AND superseded_at IS NULL AND expires_at > now()
                FROM identity.phone_sign_in_challenges WHERE id = $1
                FOR UPDATE
                """,
                challengeId))
            {
                challenge = await ReadChallengeAsync(read, cancellationToken);
            }

            var purpose = linkAccountId is null ? SignInPurpose : LinkPurpose;
            if (challenge is null || challenge.Purpose != purpose || challenge.AccountId != linkAccountId || !challenge.Open)
            {
                throw Expired();
            }

            if (challenge.Attempts >= challenge.MaxAttempts)
            {
                throw TooManyAttempts();
            }

            // SEC-1 F-5: five wrong tries per code times many codes is still a ceiling a day per phone.
            await RequireUnderDailyLimitsAsync(unitOfWork, challenge.Phone, cancellationToken, codesToo: false);

            if (!CryptographicOperations.FixedTimeEquals(challenge.CodeHash, PhoneSignInKey.HashCode(secret, challengeId, typed)))
            {
                var attempts = challenge.Attempts + 1;
                await using (var count = unitOfWork.Command("UPDATE identity.phone_sign_in_challenges SET attempts = $2 WHERE id = $1", challengeId, attempts))
                {
                    await count.ExecuteNonQueryAsync(cancellationToken);
                }

                if (attempts >= challenge.MaxAttempts)
                {
                    await AuditWriter.WriteAsync(
                        unitOfWork,
                        new AuditEvent(null, "system", null, "phone_sign_in.locked", "phone_sign_in_challenge", challengeId, correlationId, new { purpose, attempts }),
                        cancellationToken);
                }

                await unitOfWork.CommitAsync(cancellationToken);
                throw attempts >= challenge.MaxAttempts
                    ? TooManyAttempts()
                    : new DomainRuleViolationException(ViolationKind.Validation, "phone_sign_in.code_mismatch", "The code is not right.", "code");
            }

            await using (var consume = unitOfWork.Command("UPDATE identity.phone_sign_in_challenges SET consumed_at = now() WHERE id = $1", challengeId))
            {
                await consume.ExecuteNonQueryAsync(cancellationToken);
            }

            await unitOfWork.CommitAsync(cancellationToken);
            e164 = challenge.Phone;
        }

        return linkAccountId is { } accountId
            ? await LinkPhoneAsync(accountId, e164, challengeId, correlationId, cancellationToken)
            : await SignInAsync(e164, challengeId, correlationId, cancellationToken);
    }

    /// <summary>
    /// 429 `phone_sign_in.daily_limit` with `Retry-After` when the phone has had <see cref="PhoneSignInSettings.SendsPerPhonePerDay"/>
    /// codes, or <see cref="PhoneSignInSettings.WrongCodesPerPhonePerDay"/> wrong tries, in the last 24 hours.
    /// </summary>
    private async Task RequireUnderDailyLimitsAsync(UnitOfWork unitOfWork, string e164, CancellationToken cancellationToken, bool codesToo = true)
    {
        await using var day = unitOfWork.Command(
            """
            SELECT count(*)::int, coalesce(sum(attempts), 0)::int,
                   extract(epoch FROM min(created_at) + interval '1 day' - now())
            FROM identity.phone_sign_in_challenges
            WHERE phone_e164 = $1 AND created_at > now() - interval '1 day'
            """,
            e164);
        await using var reader = await day.ExecuteReaderAsync(cancellationToken);
        await reader.ReadAsync(cancellationToken);
        var codes = reader.GetInt32(0);
        var wrong = reader.GetInt32(1);
        var wait = reader.IsDBNull(2) ? 0d : Convert.ToDouble(reader.GetValue(2), CultureInfo.InvariantCulture);
        if ((codesToo && codes >= settings.SendsPerPhonePerDay) || wrong >= settings.WrongCodesPerPhonePerDay)
        {
            throw new DomainRuleViolationException(ViolationKind.TooManyRequests, "phone_sign_in.daily_limit", "Too many codes for this phone today. Try again tomorrow.")
            {
                RetryAfter = TimeSpan.FromSeconds(Math.Max(60, Math.Ceiling(wait)))
            };
        }
    }

    public async Task LinkSignInAsync(Guid accountId, string issuer, string subject, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, accountId, null, cancellationToken);
        await using (var find = unitOfWork.Command("SELECT id FROM identity.find_account_by_external_identity($1, $2)", issuer, subject))
        {
            if (await find.ExecuteScalarAsync(cancellationToken) is Guid linked)
            {
                if (linked != accountId)
                {
                    throw new InvalidOperationException("The phone sign-in belongs to another account.");
                }

                return;
            }
        }

        await using (var insert = unitOfWork.Command(
            "INSERT INTO identity.external_identities (id, user_account_id, issuer, subject, created_at) VALUES ($1, $2, $3, $4, now())",
            Guid.CreateVersion7(), accountId, issuer, subject))
        {
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }

        await unitOfWork.CommitAsync(cancellationToken);
    }

    private async Task<PhoneVerified> SignInAsync(string e164, Guid challengeId, string correlationId, CancellationToken cancellationToken)
    {
        var existing = await FindByPhoneAsync(e164, cancellationToken);
        if (existing is { } found)
        {
            if (found.Status == AccountStatus.Disabled)
            {
                throw new DomainRuleViolationException(ViolationKind.Forbidden, "account.disabled", "This account is disabled.");
            }

            await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, found.Id, null, cancellationToken);
            await AuditWriter.WriteAsync(
                unitOfWork,
                new AuditEvent(null, "user", found.Id, "phone_sign_in.succeeded", "user_account", found.Id, correlationId, new { challengeId }),
                cancellationToken);
            await unitOfWork.CommitAsync(cancellationToken);
            return new PhoneVerified(found.Id, e164, AccountCreated: false);
        }

        var accountId = Guid.CreateVersion7();
        try
        {
            await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, accountId, null, cancellationToken);
            await using (var insert = unitOfWork.Command(
                """
                INSERT INTO identity.user_accounts
                    (id, status, email, email_verified, phone_e164, phone_verified_at, mfa_enabled, identity_synced_at, created_at, updated_at)
                VALUES ($1, 'active', NULL, false, $2, now(), false, now(), now(), now())
                """,
                accountId, e164))
            {
                await insert.ExecuteNonQueryAsync(cancellationToken);
            }

            await AuditWriter.WriteAsync(
                unitOfWork,
                new AuditEvent(null, "user", accountId, "account.created", "user_account", accountId, correlationId, new { signIn = "phone" }),
                cancellationToken);
            await AuditWriter.WriteAsync(
                unitOfWork,
                new AuditEvent(null, "user", accountId, "phone_sign_in.succeeded", "user_account", accountId, correlationId, new { challengeId }),
                cancellationToken);
            await unitOfWork.CommitAsync(cancellationToken);
            return new PhoneVerified(accountId, e164, AccountCreated: true);
        }
        catch (PostgresException e) when (e.SqlState == UniqueViolation)
        {
            // Two right codes for one new phone raced; the other one made the account.
            var raced = await FindByPhoneAsync(e164, cancellationToken)
                ?? throw new InvalidOperationException("The account vanished after a unique-key race.", e);
            return new PhoneVerified(raced.Id, e164, AccountCreated: false);
        }
    }

    private async Task<PhoneVerified> LinkPhoneAsync(Guid accountId, string e164, Guid challengeId, string correlationId, CancellationToken cancellationToken)
    {
        if (await FindByPhoneAsync(e164, cancellationToken) is { } owner && owner.Id != accountId)
        {
            throw new DomainRuleViolationException(ViolationKind.Conflict, "phone.in_use", "This number signs in to another account.", "phone");
        }

        try
        {
            await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, accountId, null, cancellationToken);
            await using (var update = unitOfWork.Command(
                """
                UPDATE identity.user_accounts
                SET phone_e164 = $2, phone_verified_at = now(), updated_at = now(), version = version + 1
                WHERE id = $1
                """,
                accountId, e164))
            {
                if (await update.ExecuteNonQueryAsync(cancellationToken) == 0)
                {
                    throw new DomainRuleViolationException(ViolationKind.NotFound, "account.not_provisioned", "Start a session first.");
                }
            }

            await AuditWriter.WriteAsync(
                unitOfWork,
                new AuditEvent(null, "user", accountId, "account.phone_linked", "user_account", accountId, correlationId, new { challengeId }),
                cancellationToken);
            await unitOfWork.CommitAsync(cancellationToken);
            return new PhoneVerified(accountId, e164, AccountCreated: false);
        }
        catch (PostgresException e) when (e.SqlState == UniqueViolation)
        {
            throw new DomainRuleViolationException(ViolationKind.Conflict, "phone.in_use", "This number signs in to another account.", "phone");
        }
    }

    private async Task<(Guid Id, AccountStatus Status)?> FindByPhoneAsync(string e164, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, null, null, cancellationToken);
        await using var command = unitOfWork.Command("SELECT id, status FROM identity.find_account_by_phone($1)", e164);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        return await reader.ReadAsync(cancellationToken)
            ? (reader.GetGuid(0), StoredValue.Parse<AccountStatus>(reader.GetString(1)))
            : null;
    }

    private async Task<byte[]> RequireKeyAsync(CancellationToken cancellationToken)
    {
        if (!sender.IsAvailable || await key.GetAsync(cancellationToken) is not { } secret)
        {
            throw new DomainRuleViolationException(ViolationKind.ServiceUnavailable, "phone_sign_in.unavailable", "Phone sign-in is not available right now.");
        }

        return secret;
    }

    private static async Task<Challenge?> ReadChallengeAsync(NpgsqlCommand command, CancellationToken cancellationToken)
    {
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
        {
            return null;
        }

        return new Challenge(
            reader.GetString(0),
            reader.GetString(1),
            await reader.IsDBNullAsync(2, cancellationToken) ? null : reader.GetGuid(2),
            (byte[])reader.GetValue(3),
            reader.GetInt32(4),
            reader.GetInt32(5),
            reader.GetBoolean(6));
    }

    private static DomainRuleViolationException Expired() =>
        new(ViolationKind.Validation, "phone_sign_in.code_expired", "This code is no longer valid. Ask for a new one.", "code");

    private static DomainRuleViolationException TooManyAttempts() =>
        new(ViolationKind.TooManyRequests, "phone_sign_in.too_many_attempts", "Too many wrong codes. Ask for a new one.")
        {
            RetryAfter = TimeSpan.FromSeconds(1)
        };

    private sealed record Challenge(string Phone, string Purpose, Guid? AccountId, byte[] CodeHash, int Attempts, int MaxAttempts, bool Open);
}
