using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Billing.Domain;
using ProMarket.Platform.Modules.Notifications.Domain;

namespace ProMarket.Platform.Modules.Billing;

/// <summary>One invited business in the referrer's list: its name and where it stands, nothing else about it.</summary>
public sealed record ReferralInviteView(string BusinessName, string Status, DateTimeOffset JoinedAt);

/// <summary>A business's referral code, the businesses invited with it, and how many referral months it earned this year.</summary>
public sealed record ReferralOverviewView(string Code, IReadOnlyList<ReferralInviteView> Invited, int CreditsThisYear, int CapPerYear);

/// <summary>
/// The referral program (docs/53 section 8, GROW-2): a professional invites a professional with a link
/// `?ref=CODE`. The code is made on first use and never changes. A business opened with a code is recorded as
/// referred once (never by itself, never by another business of the same owner account); its first paid month gives
/// the referrer a free month (at most 12 a year) and the invited business one too.
/// </summary>
public interface IReferralService
{
    /// <summary>The business's code (made now when it has none) and its invited businesses, newest first.</summary>
    Task<ReferralOverviewView> GetAsync(TenantContext tenant, CancellationToken cancellationToken);

    /// <summary>
    /// Records that <paramref name="organizationId"/>, just opened by <paramref name="caller"/>, came with
    /// <paramref name="code"/>. Returns false, writing nothing, when the code is unknown or malformed, the referrer is
    /// not active, or it is a self-referral: opening a business never fails because of a code.
    /// </summary>
    Task<bool> RecordAsync(Guid callerAccountId, Guid organizationId, string? code, string correlationId, CancellationToken cancellationToken);
}

public sealed class ReferralService(IDataSourceProvider dataSources) : IReferralService
{
    private const int InvitesShown = 200;
    private const int CodeAttempts = 6;

    public async Task<ReferralOverviewView> GetAsync(TenantContext tenant, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        var code = await EnsureCodeAsync(unitOfWork, tenant.OrganizationId, cancellationToken);

        var invited = new List<ReferralInviteView>();
        await using (var list = unitOfWork.Command(
            $"""
            SELECT o.display_name, r.status, r.created_at
            FROM billing.referrals r
            JOIN organizations.organizations o ON o.id = r.referred_organization_id
            WHERE r.referrer_organization_id = $1
            ORDER BY r.created_at DESC, r.id DESC
            LIMIT {InvitesShown}
            """,
            tenant.OrganizationId))
        await using (var reader = await list.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                invited.Add(new ReferralInviteView(reader.GetString(0), reader.GetString(1), reader.GetFieldValue<DateTimeOffset>(2)));
            }
        }

        var credits = await CreditsInWindowAsync(unitOfWork, tenant.OrganizationId, cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return new ReferralOverviewView(code, invited, credits, ReferralRules.CapPerYear);
    }

    public async Task<bool> RecordAsync(Guid callerAccountId, Guid organizationId, string? code, string correlationId, CancellationToken cancellationToken)
    {
        if (ReferralRules.Normalize(code) is not { } normalized)
        {
            return false;
        }

        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        Guid referrer;
        await using (var find = unitOfWork.Command(
            """
            SELECT c.organization_id
            FROM billing.referral_codes c
            JOIN organizations.organizations o ON o.id = c.organization_id AND o.status = 'active'
            WHERE c.code = $1
            """,
            normalized))
        {
            if (await find.ExecuteScalarAsync(cancellationToken) is not Guid found)
            {
                return false;
            }

            referrer = found;
        }

        // Owners now and the account that opened the business: either one is the same person as the caller.
        var owners = new List<Guid>();
        await using (var accounts = unitOfWork.Command(
            """
            SELECT user_account_id FROM organizations.memberships WHERE organization_id = $1 AND role = 'owner' AND status = 'active'
            UNION
            SELECT created_by_user_id FROM organizations.organizations WHERE id = $1 AND created_by_user_id IS NOT NULL
            """,
            referrer))
        await using (var reader = await accounts.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                owners.Add(reader.GetGuid(0));
            }
        }

        if (referrer == organizationId || ReferralRules.IsSelfReferral(owners, callerAccountId))
        {
            return false;
        }

        var referralId = Guid.CreateVersion7();
        await using (var insert = unitOfWork.Command(
            """
            INSERT INTO billing.referrals (id, referrer_organization_id, referred_organization_id, code, status, created_at)
            VALUES ($1, $2, $3, $4, 'joined', now())
            ON CONFLICT (referred_organization_id) DO NOTHING
            """,
            referralId, referrer, organizationId, normalized))
        {
            if (await insert.ExecuteNonQueryAsync(cancellationToken) == 0)
            {
                return false;
            }
        }

        await AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(referrer, "user", callerAccountId, "billing.referral.recorded", "referral", referralId, correlationId, new { referredOrganizationId = organizationId }),
            cancellationToken);
        await unitOfWork.CommitAsync(cancellationToken);
        return true;
    }

    /// <summary>
    /// Called inside the transaction that records a business's paid month (<see cref="SubscriptionLedger.InvoiceAsync"/>).
    /// When the business was referred and has not paid before, the referrer gets a free month unless it is at the
    /// yearly cap, the business gets one too, both with an audit entry and an in-app notice. Replaying a payment
    /// changes nothing: the referral leaves `joined` once.
    /// </summary>
    public static async Task OnFirstPaymentAsync(UnitOfWork unitOfWork, Guid referredOrganizationId, string correlationId, CancellationToken cancellationToken)
    {
        Guid referralId;
        Guid referrer;
        await using (var read = unitOfWork.Command(
            "SELECT id, referrer_organization_id FROM billing.referrals WHERE referred_organization_id = $1 AND status = 'joined' FOR UPDATE",
            referredOrganizationId))
        await using (var reader = await read.ExecuteReaderAsync(cancellationToken))
        {
            if (!await reader.ReadAsync(cancellationToken))
            {
                return;
            }

            referralId = reader.GetGuid(0);
            referrer = reader.GetGuid(1);
        }

        // Two of one referrer's invited businesses paying at once are counted one after the other.
        await using (var serialize = unitOfWork.Command("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", $"referral:{referrer}"))
        {
            await serialize.ExecuteNonQueryAsync(cancellationToken);
        }

        var credited = ReferralRules.UnderCap(await CreditsInWindowAsync(unitOfWork, referrer, cancellationToken));
        await using (var update = unitOfWork.Command(
            "UPDATE billing.referrals SET status = $2, paid_at = now(), credited_at = CASE WHEN $2 = 'credited' THEN now() END WHERE id = $1",
            referralId, credited ? ReferralStates.Credited : ReferralStates.Paid))
        {
            await update.ExecuteNonQueryAsync(cancellationToken);
        }

        if (credited)
        {
            await GrantAsync(unitOfWork, referrer, ReferralRules.ReasonReferrer, referralId, correlationId, referredOrganizationId, cancellationToken);
            await OwnerNotices.SendAsync(
                unitOfWork, referrer, "referral.credited", "person", referralId, referralId.ToString(), new Dictionary<string, Guid>(),
                new TemplateWords(
                    "חודש חינם: בעל מקצוע שהזמנת התחיל לשלם",
                    "העסק שהזמנתם שילם את החודש הראשון, והחודש הבא במנוי שלכם עלינו. לא תחויבו בחידוש הקרוב. תודה שהבאתם עוד בעל מקצוע."),
                cancellationToken);
        }
        else
        {
            await AuditWriter.WriteAsync(
                unitOfWork,
                new AuditEvent(referrer, "system", null, "billing.referral.cap_reached", "referral", referralId, correlationId, new { cap = ReferralRules.CapPerYear }),
                cancellationToken);
        }

        await GrantAsync(unitOfWork, referredOrganizationId, ReferralRules.ReasonWelcome, referralId, correlationId, referrer, cancellationToken);
        await OwnerNotices.SendAsync(
            unitOfWork, referredOrganizationId, "referral.welcome", "person", referralId, referralId.ToString(), new Dictionary<string, Guid>(),
            new TemplateWords(
                "חודש חינם מתנה על ההצטרפות בהזמנה",
                "הגעתם בהזמנה של בעל מקצוע, ולכן החודש הבא במנוי עלינו. לא תחויבו בחידוש הקרוב."),
            cancellationToken);
    }

    private static async Task GrantAsync(
        UnitOfWork unitOfWork, Guid organizationId, string reason, Guid referralId, string correlationId, Guid other, CancellationToken cancellationToken)
    {
        var id = Guid.CreateVersion7();
        await using (var insert = unitOfWork.Command(
            """
            INSERT INTO billing.credits (organization_id, id, reason, referral_id, created_at)
            VALUES ($1, $2, $3, $4, now())
            ON CONFLICT (organization_id, referral_id) WHERE referral_id IS NOT NULL DO NOTHING
            """,
            organizationId, id, reason, referralId))
        {
            if (await insert.ExecuteNonQueryAsync(cancellationToken) == 0)
            {
                return;
            }
        }

        await AuditWriter.WriteAsync(
            unitOfWork,
            new AuditEvent(organizationId, "system", null, reason == ReferralRules.ReasonReferrer ? "billing.referral.credited" : "billing.referral.welcome_credited", "credit", id, correlationId,
                new { referralId, otherOrganizationId = other }),
            cancellationToken);
    }

    private static async Task<int> CreditsInWindowAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken)
    {
        await using var count = unitOfWork.Command(
            "SELECT count(*)::int FROM billing.credits WHERE organization_id = $1 AND reason = 'referral' AND created_at > now() - make_interval(days => $2)",
            organizationId, (int)ReferralRules.CapWindow.TotalDays);
        return (int)(await count.ExecuteScalarAsync(cancellationToken))!;
    }

    /// <summary>The business's code; made (random, unique) when it has none, tolerating a concurrent first call.</summary>
    private static async Task<string> EnsureCodeAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken)
    {
        for (var attempt = 0; attempt < CodeAttempts; attempt++)
        {
            await using (var existing = unitOfWork.Command("SELECT code FROM billing.referral_codes WHERE organization_id = $1", organizationId))
            {
                if (await existing.ExecuteScalarAsync(cancellationToken) is string code)
                {
                    return code;
                }
            }

            await using var insert = unitOfWork.Command(
                "INSERT INTO billing.referral_codes (organization_id, code, created_at) VALUES ($1, $2, now()) ON CONFLICT DO NOTHING",
                organizationId, ReferralRules.NewCode());
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }

        throw new InvalidOperationException("Could not make a unique referral code.");
    }
}
