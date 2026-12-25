using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Identity.PhoneSignIn;
using ProMarket.Platform.Modules.Media;
using ProMarket.Platform.Modules.Privacy.Application;

namespace ProMarket.Platform.Modules.Identity.Application;

/// <summary>Deletes a user from the customer pool (Cognito AdminDeleteUser on that one pool).</summary>
public interface ICognitoUserDeleter
{
    Task DeleteAsync(string issuer, string username, CancellationToken cancellationToken);
}

/// <summary>A person deletes their own login (docs/32 section 9, A-1 and A-2).</summary>
public interface IAccountDeletionService
{
    /// <summary>
    /// Ends every membership, removes the account and detaches each studio's person record, in one transaction.
    /// The API deletes the Cognito user after it returns. 400 `account.confirmation_mismatch`, 404 `account.not_provisioned`,
    /// 409 `account.sole_owner` with `organizationIds`.
    /// </summary>
    Task DeleteMineAsync(SignIn signIn, string? confirmEmail, CancellationToken cancellationToken);
}

/// <remarks>
/// The marketplace part (task PRIV-1): in every business the account wrote to, <see cref="CustomerErasure"/> erases the
/// customer's messages and inquiry text and anonymizes the person the inquiry made; the phone sign-in challenges of the
/// account's phone go; the foreign keys turn its reviews into "former customer" ones. Pictures of erased messages are
/// deleted from the store after the commit.
/// </remarks>
public sealed class AccountDeletionService(IDataSourceProvider dataSources, IMediaStore? mediaStore = null) : IAccountDeletionService
{
    public async Task DeleteMineAsync(SignIn signIn, string? confirmEmail, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, null, null, cancellationToken);
        var (accountId, email, phone) = await FindAsync(unitOfWork, signIn, cancellationToken);
        if (!Confirms(confirmEmail, email, phone))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "account.confirmation_mismatch", "Type your account's email to confirm.", "confirmEmail");
        }

        // As the account, memberships_app_update (0043) and people_app_select show its own rows in every studio.
        await AsAccountAsync(unitOfWork, accountId, cancellationToken);

        var memberships = new List<(Guid OrganizationId, Guid Id, string Role, string Status)>();
        await using (var command = unitOfWork.Command(
            "SELECT organization_id, id, role, status FROM organizations.memberships WHERE user_account_id = $1 ORDER BY organization_id, id FOR UPDATE",
            accountId))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                memberships.Add((reader.GetGuid(0), reader.GetGuid(1), reader.GetString(2), reader.GetString(3)));
            }
        }

        // One owner per studio (ux_memberships_one_owner), so a live owner membership is the studio's only owner.
        var soleOwner = memberships.Where(m => m.Role == "owner" && m.Status != "removed").Select(m => m.OrganizationId).Distinct().ToList();
        if (soleOwner.Count > 0)
        {
            throw new DomainRuleViolationException(ViolationKind.Conflict, "account.sole_owner", "Transfer ownership of your studio before deleting your account.")
            {
                Extensions = new Dictionary<string, object?> { ["organizationIds"] = soleOwner }
            };
        }

        var studios = memberships.Select(m => m.OrganizationId).ToHashSet();
        await using (var command = unitOfWork.Command("SELECT DISTINCT organization_id FROM people.people WHERE user_account_id = $1", accountId))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                studios.Add(reader.GetGuid(0));
            }
        }

        // Businesses the customer wrote to whose person record no longer names the login (merged or detached).
        await using (var command = unitOfWork.Command("SELECT DISTINCT organization_id FROM marketplace.inquiries WHERE customer_account_id = $1", accountId))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                studios.Add(reader.GetGuid(0));
            }
        }

        var mediaKeys = new List<string>();

        foreach (var organizationId in studios.Order())
        {
            await unitOfWork.SetTenantAsync(accountId, organizationId, cancellationToken);
            var ids = memberships.Where(m => m.OrganizationId == organizationId).Select(m => m.Id).ToArray();
            await ExecuteAsync(
                unitOfWork,
                """
                UPDATE organizations.ownership_transfers SET status = 'cancelled', updated_at = now(), version = version + 1
                WHERE organization_id = $1 AND status = 'pending' AND (from_membership_id = ANY($2) OR to_membership_id = ANY($2))
                """,
                cancellationToken,
                organizationId,
                ids);
            await ExecuteAsync(
                unitOfWork,
                """
                UPDATE organizations.memberships SET status = 'removed', updated_at = now(), version = version + 1
                WHERE organization_id = $1 AND user_account_id = $2 AND status <> 'removed'
                """,
                cancellationToken,
                organizationId,
                accountId);

            // A push subscription is this login's device; the person record and its inbox stay with the studio.
            await ExecuteAsync(
                unitOfWork,
                """
                DELETE FROM notifications.push_subscriptions s
                USING people.people p
                WHERE s.organization_id = $1 AND p.organization_id = s.organization_id AND p.id = s.person_id AND p.user_account_id = $2
                """,
                cancellationToken,
                organizationId,
                accountId);
            await AuditWriter.WriteAsync(unitOfWork, new AuditEvent(organizationId, "user", accountId, "account.deleted", "user_account", accountId, signIn.CorrelationId), cancellationToken);

            var erased = await CustomerErasure.EraseInBusinessAsync(unitOfWork, organizationId, accountId, cancellationToken);
            mediaKeys.AddRange(erased.MediaKeys);
            if (erased.Any)
            {
                // Counts only: never the words or the name.
                await AuditWriter.WriteAsync(
                    unitOfWork,
                    new AuditEvent(organizationId, "user", accountId, "customer.erased", "user_account", accountId, signIn.CorrelationId, new { inquiries = erased.Inquiries, messages = erased.Messages, people = erased.People }),
                    cancellationToken);
            }
        }

        // The codes sent to the account's phone (HMACs and the number), whether or not they were used.
        await ExecuteAsync(
            unitOfWork,
            "DELETE FROM identity.phone_sign_in_challenges WHERE account_id = $1 OR ($2::text IS NOT NULL AND phone_e164 = $2)",
            cancellationToken,
            accountId,
            phone);

        // The foreign keys of migration 0022 clear the account from memberships, people and the studios it created,
        // and delete its sign-in links and join attempts.
        await AsAccountAsync(unitOfWork, accountId, cancellationToken);
        await ExecuteAsync(unitOfWork, "DELETE FROM identity.user_accounts WHERE id = $1", cancellationToken, accountId);
        await AuditWriter.WriteAsync(unitOfWork, new AuditEvent(null, "user", accountId, "account.deleted", "user_account", accountId, signIn.CorrelationId, new { studios = studios.Count }), cancellationToken);

        await unitOfWork.CommitAsync(cancellationToken);
        if (mediaStore is not null && mediaKeys.Count > 0)
        {
            await mediaStore.DeleteAsync(mediaKeys, CancellationToken.None);
        }
    }

    /// <summary>The account's email as typed, or, for an account that signs in by phone (M-6), its phone number in any spelling.</summary>
    private static bool Confirms(string? typed, string? email, string? phone)
    {
        var value = typed?.Trim() ?? string.Empty;
        if (value.Length == 0)
        {
            return false;
        }

        if (email is not null && string.Equals(value, email, StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        try
        {
            return phone is not null && IsraeliMobile.Normalize(value) == phone;
        }
        catch (DomainRuleViolationException)
        {
            return false;
        }
    }

    private static async Task<(Guid Id, string? Email, string? Phone)> FindAsync(UnitOfWork unitOfWork, SignIn signIn, CancellationToken cancellationToken)
    {
        // Row-level security hides the account until its id is set (migration 0040), so the sign-in names the
        // account through the SECURITY DEFINER lookup, and the row is then locked as that account.
        Guid accountId;
        await using (var lookup = unitOfWork.Command("SELECT id FROM identity.find_account_by_external_identity($1, $2)", signIn.Issuer, signIn.Subject))
        {
            accountId = await lookup.ExecuteScalarAsync(cancellationToken) as Guid?
                ?? throw NotProvisioned();
        }

        await AsAccountAsync(unitOfWork, accountId, cancellationToken);
        await using var command = unitOfWork.Command("SELECT email, phone_e164 FROM identity.user_accounts WHERE id = $1 FOR UPDATE", accountId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
        {
            throw NotProvisioned();
        }

        return (accountId, await reader.IsDBNullAsync(0, cancellationToken) ? null : reader.GetString(0), await reader.IsDBNullAsync(1, cancellationToken) ? null : reader.GetString(1));
    }

    private static DomainRuleViolationException NotProvisioned() =>
        new(ViolationKind.NotFound, "account.not_provisioned", "Start a session first.");

    /// <summary>The account with no studio, the way account routes run.</summary>
    private static Task AsAccountAsync(UnitOfWork unitOfWork, Guid accountId, CancellationToken cancellationToken) =>
        ExecuteAsync(unitOfWork, "SELECT set_config('app.user_account_id', $1, true), set_config('app.organization_id', '', true)", cancellationToken, accountId.ToString());

    private static async Task ExecuteAsync(UnitOfWork unitOfWork, string sql, CancellationToken cancellationToken, params object?[] parameters)
    {
        await using var command = unitOfWork.Command(sql, parameters);
        await command.ExecuteNonQueryAsync(cancellationToken);
    }
}
