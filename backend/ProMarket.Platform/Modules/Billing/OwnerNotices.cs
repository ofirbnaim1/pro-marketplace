using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Notifications.Application;
using ProMarket.Platform.Modules.Notifications.Domain;

namespace ProMarket.Platform.Modules.Billing;

/// <summary>
/// A notice to a business's owners from the billing module and the nudge run, as the platform role inside the
/// caller's transaction: one notification request per owner (inbox item now, push by the delivery job), so a retried
/// run never doubles a message (the request's dedupe key includes the occurrence).
/// </summary>
public static class OwnerNotices
{
    /// <summary>The people records of the business's active owners.</summary>
    public static async Task<IReadOnlyList<Guid>> OwnerPersonsAsync(UnitOfWork unitOfWork, Guid organizationId, CancellationToken cancellationToken)
    {
        var people = new List<Guid>();
        await using var command = unitOfWork.Command(
            """
            SELECT p.id
            FROM organizations.memberships m
            JOIN people.people p ON p.organization_id = m.organization_id AND p.membership_id = m.id
            WHERE m.organization_id = $1 AND m.role = 'owner' AND m.status = 'active'
            ORDER BY p.id
            """,
            organizationId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
        {
            people.Add(reader.GetGuid(0));
        }

        return people;
    }

    /// <summary>Tells every owner; returns how many notices were written (0 when the occurrence was already sent).</summary>
    public static async Task<int> SendAsync(
        UnitOfWork unitOfWork,
        Guid organizationId,
        string kind,
        string subjectType,
        Guid subjectId,
        string occurrence,
        IReadOnlyDictionary<string, Guid> data,
        TemplateWords inboxWords,
        CancellationToken cancellationToken)
    {
        var sent = 0;
        foreach (var person in await OwnerPersonsAsync(unitOfWork, organizationId, cancellationToken))
        {
            var request = new NotificationRequest(
                organizationId, person, kind, subjectType, subjectType == "person" ? person : subjectId, data, occurrence, inboxWords);
            if (await NotificationRequests.WriteAsync(unitOfWork, request, cancellationToken) is not null)
            {
                sent++;
            }
        }

        return sent;
    }
}
