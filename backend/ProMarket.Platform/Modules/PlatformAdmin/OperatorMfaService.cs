using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Security;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Marketplace.Infrastructure;

namespace ProMarket.Platform.Modules.PlatformAdmin;

/// <summary>What the operator console needs to know about this sign-in's second factor.</summary>
/// <param name="Enrolled">An authenticator app is confirmed for the operator.</param>
/// <param name="Verified">This sign-in passed the second factor.</param>
/// <param name="StepUpActive">It did so within the step-up window, so sensitive actions are allowed.</param>
public sealed record OperatorMfaState(bool Enrolled, bool Verified, bool StepUpActive, int RecoveryCodesLeft);

public sealed record OperatorMfaEnrollment(string Secret, string ProvisioningUri);

/// <summary>
/// The operator's own second factor (SEC-3; docs/security/security-procedures.md section 3): a TOTP authenticator
/// app plus ten single-use recovery codes, independent of the identity provider, so the rule is enforced and tested
/// in this code. A sign-in counts as verified per access token `auth_time`; a sensitive action needs a verification
/// within <see cref="StepUpWindowMinutes"/>. Every call is bound to the operator the token belongs to.
/// </summary>
public interface IOperatorMfaService
{
    /// <summary>The state of one sign-in (<paramref name="authTime"/> is the token's `auth_time`; null when it has none).</summary>
    Task<OperatorMfaState> StateAsync(Guid operatorId, long? authTime, CancellationToken cancellationToken);

    /// <summary>Starts (or restarts) enrolment; an enrolled operator needs an active step-up first. The secret is shown once.</summary>
    Task<OperatorMfaEnrollment> BeginEnrollmentAsync(OperatorContext caller, long? authTime, CancellationToken cancellationToken);

    /// <summary>Confirms the first code, switches the factor on, verifies this sign-in and returns the recovery codes (shown once).</summary>
    Task<IReadOnlyList<string>> ConfirmEnrollmentAsync(OperatorContext caller, long? authTime, string? code, CancellationToken cancellationToken);

    /// <summary>Verifies this sign-in with an authenticator code or one recovery code (which is then spent).</summary>
    Task<OperatorMfaState> VerifyAsync(OperatorContext caller, long? authTime, string? code, CancellationToken cancellationToken);

    /// <summary>Replaces every recovery code with ten new ones; needs an active step-up.</summary>
    Task<IReadOnlyList<string>> RegenerateRecoveryCodesAsync(OperatorContext caller, long? authTime, CancellationToken cancellationToken);
}

public sealed class OperatorMfaService(
    IDataSourceProvider dataSources,
    IVerificationDataKeys keys,
    TimeProvider clock) : IOperatorMfaService
{
    public const int StepUpWindowMinutes = 10;
    public const int RecoveryCodeCount = 10;
    public const int MaxFailedAttempts = 5;
    public const int LockMinutes = 15;
    public const string Issuer = "ProMarket";

    private const string RecoveryAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    public async Task<OperatorMfaState> StateAsync(Guid operatorId, long? authTime, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await BeginAsync(cancellationToken);
        return await ReadStateAsync(unitOfWork, operatorId, authTime, cancellationToken);
    }

    public async Task<OperatorMfaEnrollment> BeginEnrollmentAsync(OperatorContext caller, long? authTime, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await BeginAsync(cancellationToken);
        var state = await ReadStateAsync(unitOfWork, caller.OperatorId, authTime, cancellationToken);
        if (state.Enrolled && !state.StepUpActive)
        {
            throw StepUpRequired();
        }

        var secret = Totp.NewSecret();
        var version = keys.CurrentVersion;
        var cipher = OperatorMfaCipher.Encrypt(await OperatorMfaCipher.KeyAsync(keys, version, cancellationToken), secret, caller.OperatorId, version);

        // A second enrolment replaces the first only once it is confirmed; until then the live factor keeps working.
        if (state.Enrolled)
        {
            await using var pending = unitOfWork.Command(
                "UPDATE platform_admin.operator_mfa SET pending_secret_cipher = $2, pending_key_version = $3, updated_at = now() WHERE operator_id = $1",
                caller.OperatorId, cipher, version);
            await pending.ExecuteNonQueryAsync(cancellationToken);
        }
        else
        {
            await using var insert = unitOfWork.Command(
                """
                INSERT INTO platform_admin.operator_mfa (operator_id, secret_cipher, key_version, created_at, updated_at)
                VALUES ($1, $2, $3, now(), now())
                ON CONFLICT (operator_id) DO UPDATE SET secret_cipher = EXCLUDED.secret_cipher, key_version = EXCLUDED.key_version,
                    last_used_step = -1, failed_attempts = 0, locked_until = NULL, updated_at = now()
                """,
                caller.OperatorId, cipher, version);
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }

        await unitOfWork.CommitAsync(cancellationToken);
        return new OperatorMfaEnrollment(Totp.ToBase32(secret), Totp.ProvisioningUri(Issuer, caller.Email, secret));
    }

    public async Task<IReadOnlyList<string>> ConfirmEnrollmentAsync(OperatorContext caller, long? authTime, string? code, CancellationToken cancellationToken)
    {
        var authTimeValue = RequireAuthTime(authTime);
        await using var unitOfWork = await BeginAsync(cancellationToken);
        var row = await LockRowAsync(unitOfWork, caller.OperatorId, cancellationToken)
            ?? throw new DomainRuleViolationException(ViolationKind.Conflict, "operator.mfa_not_started", "Start the set-up first.");
        var wasEnrolled = row.ConfirmedAt is not null;
        if (wasEnrolled && row.PendingCipher is null)
        {
            throw new DomainRuleViolationException(ViolationKind.Conflict, "operator.mfa_not_started", "Start the set-up first.");
        }

        if (wasEnrolled && !(await ReadStateAsync(unitOfWork, caller.OperatorId, authTime, cancellationToken)).StepUpActive)
        {
            throw StepUpRequired();
        }

        await EnsureNotLockedAsync(unitOfWork, row, cancellationToken);
        var cipher = wasEnrolled ? row.PendingCipher! : row.Cipher;
        var version = wasEnrolled ? row.PendingKeyVersion!.Value : row.KeyVersion;
        var secret = OperatorMfaCipher.Decrypt(await OperatorMfaCipher.KeyAsync(keys, version, cancellationToken), cipher, caller.OperatorId, version);
        if (Totp.Verify(secret, code, clock.GetUtcNow()) is not { } step)
        {
            await FailAsync(unitOfWork, caller, "operator.mfa.enrolment_failed", cancellationToken);
            throw InvalidCode();
        }

        await using (var update = unitOfWork.Command(
            """
            UPDATE platform_admin.operator_mfa
            SET secret_cipher = $2, key_version = $3, pending_secret_cipher = NULL, pending_key_version = NULL, confirmed_at = now(),
                last_used_step = $4, failed_attempts = 0, locked_until = NULL, updated_at = now()
            WHERE operator_id = $1
            """,
            caller.OperatorId, cipher, version, step))
        {
            await update.ExecuteNonQueryAsync(cancellationToken);
        }

        var codes = await NewRecoveryCodesAsync(unitOfWork, caller.OperatorId, cancellationToken);
        await MarkVerifiedAsync(unitOfWork, caller.OperatorId, authTimeValue, cancellationToken);
        await AuditAsync(unitOfWork, caller, wasEnrolled ? "operator.mfa.moved" : "operator.mfa.enrolled", cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return codes;
    }

    public async Task<OperatorMfaState> VerifyAsync(OperatorContext caller, long? authTime, string? code, CancellationToken cancellationToken)
    {
        var authTimeValue = RequireAuthTime(authTime);
        await using var unitOfWork = await BeginAsync(cancellationToken);
        var row = await LockRowAsync(unitOfWork, caller.OperatorId, cancellationToken);
        if (row is not { ConfirmedAt: not null })
        {
            throw new DomainRuleViolationException(ViolationKind.Conflict, "operator.mfa_not_enrolled", "Set up the authenticator app first.");
        }

        await EnsureNotLockedAsync(unitOfWork, row, cancellationToken);
        var entered = (code ?? string.Empty).Trim();
        var accepted = false;
        var recovery = false;
        if (entered.Count(char.IsAsciiDigit) == Totp.Digits && entered.All(c => char.IsAsciiDigit(c) || c == ' '))
        {
            var secret = OperatorMfaCipher.Decrypt(await OperatorMfaCipher.KeyAsync(keys, row.KeyVersion, cancellationToken), row.Cipher, caller.OperatorId, row.KeyVersion);
            if (Totp.Verify(secret, entered, clock.GetUtcNow(), row.LastUsedStep) is { } step)
            {
                await using var used = unitOfWork.Command(
                    "UPDATE platform_admin.operator_mfa SET last_used_step = $2, failed_attempts = 0, locked_until = NULL, updated_at = now() WHERE operator_id = $1",
                    caller.OperatorId, step);
                await used.ExecuteNonQueryAsync(cancellationToken);
                accepted = true;
            }
        }
        else if (NormalizeRecoveryCode(entered) is { } normalized)
        {
            await using var spend = unitOfWork.Command(
                "UPDATE platform_admin.operator_recovery_codes SET used_at = now() WHERE operator_id = $1 AND code_hash = $2 AND used_at IS NULL",
                caller.OperatorId, SecretToken.Hash(normalized));
            if (await spend.ExecuteNonQueryAsync(cancellationToken) == 1)
            {
                await using var reset = unitOfWork.Command(
                    "UPDATE platform_admin.operator_mfa SET failed_attempts = 0, locked_until = NULL, updated_at = now() WHERE operator_id = $1",
                    caller.OperatorId);
                await reset.ExecuteNonQueryAsync(cancellationToken);
                accepted = true;
                recovery = true;
            }
        }

        if (!accepted)
        {
            await FailAsync(unitOfWork, caller, "operator.mfa.verify_failed", cancellationToken);
            throw InvalidCode();
        }

        await MarkVerifiedAsync(unitOfWork, caller.OperatorId, authTimeValue, cancellationToken);
        if (recovery)
        {
            await AuditAsync(unitOfWork, caller, "operator.mfa.recovery_code_used", cancellationToken);
        }

        var state = await ReadStateAsync(unitOfWork, caller.OperatorId, authTime, cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return state;
    }

    public async Task<IReadOnlyList<string>> RegenerateRecoveryCodesAsync(OperatorContext caller, long? authTime, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await BeginAsync(cancellationToken);
        var state = await ReadStateAsync(unitOfWork, caller.OperatorId, authTime, cancellationToken);
        if (!state.Enrolled)
        {
            throw new DomainRuleViolationException(ViolationKind.Conflict, "operator.mfa_not_enrolled", "Set up the authenticator app first.");
        }

        if (!state.StepUpActive)
        {
            throw StepUpRequired();
        }

        var codes = await NewRecoveryCodesAsync(unitOfWork, caller.OperatorId, cancellationToken);
        await AuditAsync(unitOfWork, caller, "operator.mfa.recovery_codes_regenerated", cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return codes;
    }

    public static DomainRuleViolationException StepUpRequired() =>
        new(ViolationKind.Forbidden, "operator.mfa_step_up_required", "Enter a fresh authenticator code to do this.");

    /// <summary>`ABCDE-FGHJK` back to `ABCDEFGHJK`, or null when the text cannot be a recovery code.</summary>
    public static string? NormalizeRecoveryCode(string entered)
    {
        var normalized = new string(entered.Where(char.IsAsciiLetterOrDigit).Select(char.ToUpperInvariant).ToArray());
        return normalized.Length == 10 && normalized.All(c => RecoveryAlphabet.Contains(c, StringComparison.Ordinal)) ? normalized : null;
    }

    private static DomainRuleViolationException InvalidCode() =>
        new(ViolationKind.Validation, "operator.mfa_code_invalid", "The code is not right.", "code");

    private static long RequireAuthTime(long? authTime) =>
        authTime ?? throw new DomainRuleViolationException(ViolationKind.Unauthorized, "operator.mfa_session_unknown", "Sign in again.");

    private static async Task<OperatorMfaState> ReadStateAsync(UnitOfWork unitOfWork, Guid operatorId, long? authTime, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            $"""
            SELECT
              EXISTS (SELECT 1 FROM platform_admin.operator_mfa WHERE operator_id = $1 AND confirmed_at IS NOT NULL),
              coalesce((SELECT true FROM platform_admin.operator_mfa_sessions WHERE operator_id = $1 AND auth_time = $2), false),
              coalesce((SELECT verified_at > now() - interval '{OperatorMfaService.StepUpWindowMinutes} minutes' FROM platform_admin.operator_mfa_sessions WHERE operator_id = $1 AND auth_time = $2), false),
              (SELECT count(*) FROM platform_admin.operator_recovery_codes WHERE operator_id = $1 AND used_at IS NULL)
            """,
            operatorId,
            authTime);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        await reader.ReadAsync(cancellationToken);
        return new OperatorMfaState(reader.GetBoolean(0), reader.GetBoolean(1), reader.GetBoolean(2), (int)reader.GetInt64(3));
    }

    private sealed record MfaRow(byte[] Cipher, int KeyVersion, byte[]? PendingCipher, int? PendingKeyVersion, DateTimeOffset? ConfirmedAt, long LastUsedStep, int FailedAttempts, DateTimeOffset? LockedUntil);

    private static async Task<MfaRow?> LockRowAsync(UnitOfWork unitOfWork, Guid operatorId, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            """
            SELECT secret_cipher, key_version, pending_secret_cipher, pending_key_version, confirmed_at, last_used_step, failed_attempts, locked_until
            FROM platform_admin.operator_mfa WHERE operator_id = $1 FOR UPDATE
            """,
            operatorId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
        {
            return null;
        }

        return new MfaRow(
            (byte[])reader.GetValue(0),
            reader.GetInt32(1),
            await reader.IsDBNullAsync(2, cancellationToken) ? null : (byte[])reader.GetValue(2),
            await reader.IsDBNullAsync(3, cancellationToken) ? null : reader.GetInt32(3),
            await reader.IsDBNullAsync(4, cancellationToken) ? null : await reader.GetFieldValueAsync<DateTimeOffset>(4, cancellationToken),
            reader.GetInt64(5),
            reader.GetInt32(6),
            await reader.IsDBNullAsync(7, cancellationToken) ? null : await reader.GetFieldValueAsync<DateTimeOffset>(7, cancellationToken));
    }

    private static async Task EnsureNotLockedAsync(UnitOfWork unitOfWork, MfaRow row, CancellationToken cancellationToken)
    {
        if (row.LockedUntil is null)
        {
            return;
        }

        await using var command = unitOfWork.Command("SELECT $1 > now()", row.LockedUntil.Value);
        if ((bool)(await command.ExecuteScalarAsync(cancellationToken))!)
        {
            throw new DomainRuleViolationException(ViolationKind.TooManyRequests, "operator.mfa_locked", "Too many wrong codes. Try again in a few minutes.");
        }
    }

    /// <summary>Counts the failure and commits it, then the caller throws: a refused code must still be counted.</summary>
    private static async Task FailAsync(UnitOfWork unitOfWork, OperatorContext caller, string action, CancellationToken cancellationToken)
    {
        await using (var update = unitOfWork.Command(
            $"""
            UPDATE platform_admin.operator_mfa
            SET failed_attempts = failed_attempts + 1,
                locked_until = CASE WHEN failed_attempts + 1 >= {MaxFailedAttempts} THEN now() + interval '{LockMinutes} minutes' ELSE locked_until END,
                updated_at = now()
            WHERE operator_id = $1
            """,
            caller.OperatorId))
        {
            await update.ExecuteNonQueryAsync(cancellationToken);
        }

        await AuditAsync(unitOfWork, caller, action, cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
    }

    private static async Task MarkVerifiedAsync(UnitOfWork unitOfWork, Guid operatorId, long authTime, CancellationToken cancellationToken)
    {
        // Sign-ins older than two days are gone for good: their tokens have expired.
        await using (var prune = unitOfWork.Command(
            "DELETE FROM platform_admin.operator_mfa_sessions WHERE operator_id = $1 AND verified_at < now() - interval '2 days'",
            operatorId))
        {
            await prune.ExecuteNonQueryAsync(cancellationToken);
        }

        await using var upsert = unitOfWork.Command(
            """
            INSERT INTO platform_admin.operator_mfa_sessions (operator_id, auth_time, verified_at, created_at) VALUES ($1, $2, now(), now())
            ON CONFLICT (operator_id, auth_time) DO UPDATE SET verified_at = now()
            """,
            operatorId,
            authTime);
        await upsert.ExecuteNonQueryAsync(cancellationToken);
    }

    private static async Task<IReadOnlyList<string>> NewRecoveryCodesAsync(UnitOfWork unitOfWork, Guid operatorId, CancellationToken cancellationToken)
    {
        await using (var clear = unitOfWork.Command("DELETE FROM platform_admin.operator_recovery_codes WHERE operator_id = $1", operatorId))
        {
            await clear.ExecuteNonQueryAsync(cancellationToken);
        }

        var codes = new List<string>(RecoveryCodeCount);
        while (codes.Count < RecoveryCodeCount)
        {
            var raw = new string(Enumerable.Range(0, 10).Select(_ => RecoveryAlphabet[RandomNumberGenerator.GetInt32(RecoveryAlphabet.Length)]).ToArray());
            await using var insert = unitOfWork.Command(
                "INSERT INTO platform_admin.operator_recovery_codes (id, operator_id, code_hash, created_at) VALUES ($1, $2, $3, now()) ON CONFLICT DO NOTHING",
                Guid.CreateVersion7(), operatorId, SecretToken.Hash(raw));
            if (await insert.ExecuteNonQueryAsync(cancellationToken) == 1)
            {
                codes.Add(string.Create(CultureInfo.InvariantCulture, $"{raw[..5]}-{raw[5..]}"));
            }
        }

        return codes;
    }

    private static Task AuditAsync(UnitOfWork unitOfWork, OperatorContext caller, string action, CancellationToken cancellationToken) =>
        AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(null, "operator", caller.OperatorId, action, "operator", caller.OperatorId, caller.CorrelationId),
            cancellationToken);

    private Task<UnitOfWork> BeginAsync(CancellationToken cancellationToken) =>
        UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
}

/// <summary>
/// AES-256-GCM for the operator's TOTP secret: `[0x01][nonce 12][ciphertext][tag 16]`, bound to the operator and the
/// key version. The key is derived (HKDF-SHA256) from the verification data key of that version, so no new secret has
/// to be provisioned and the two uses never share a raw key. Any failure is 503 `operator.mfa_unavailable` (fail
/// closed); the secret is never logged.
/// </summary>
public static class OperatorMfaCipher
{
    private const byte Format = 0x01;
    private const int NonceBytes = 12;
    private const int TagBytes = 16;

    public static async Task<byte[]> KeyAsync(IVerificationDataKeys keys, int version, CancellationToken cancellationToken)
    {
        try
        {
            var root = await keys.GetAsync(version, cancellationToken);
            return HKDF.DeriveKey(HashAlgorithmName.SHA256, root, 32, info: Encoding.UTF8.GetBytes("promarket.operator-mfa.v1"));
        }
        catch (DomainRuleViolationException)
        {
            throw Unavailable();
        }
    }

    public static byte[] Encrypt(byte[] key, byte[] secret, Guid operatorId, int keyVersion)
    {
        var result = new byte[1 + NonceBytes + secret.Length + TagBytes];
        result[0] = Format;
        var nonce = result.AsSpan(1, NonceBytes);
        RandomNumberGenerator.Fill(nonce);
        using var aes = new AesGcm(key, TagBytes);
        aes.Encrypt(nonce, secret, result.AsSpan(1 + NonceBytes, secret.Length), result.AsSpan(1 + NonceBytes + secret.Length, TagBytes), AssociatedData(operatorId, keyVersion));
        return result;
    }

    public static byte[] Decrypt(byte[] key, byte[] stored, Guid operatorId, int keyVersion)
    {
        if (stored.Length < 1 + NonceBytes + TagBytes || stored[0] != Format)
        {
            throw Unavailable();
        }

        var length = stored.Length - 1 - NonceBytes - TagBytes;
        var secret = new byte[length];
        try
        {
            using var aes = new AesGcm(key, TagBytes);
            aes.Decrypt(stored.AsSpan(1, NonceBytes), stored.AsSpan(1 + NonceBytes, length), stored.AsSpan(1 + NonceBytes + length, TagBytes), secret, AssociatedData(operatorId, keyVersion));
        }
        catch (CryptographicException)
        {
            throw Unavailable();
        }

        return secret;
    }

    private static DomainRuleViolationException Unavailable() =>
        new(ViolationKind.ServiceUnavailable, "operator.mfa_unavailable", "The second factor cannot be checked right now.");

    private static byte[] AssociatedData(Guid operatorId, int keyVersion) =>
        Encoding.UTF8.GetBytes(string.Create(CultureInfo.InvariantCulture, $"promarket.operator-mfa.v1|{operatorId:D}|{keyVersion}"));
}
