using ProMarket.IntegrationTests.DatabaseMigrator;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Notifications.Application;

namespace ProMarket.IntegrationTests.Api;

/// <summary>
/// Class, pass and booking rows written straight into the database. The scheduling API is gone (docs/57 SR-3), but
/// share links can still point at a class or an offer, the public page settings at a product, and the reminders and
/// notification texts still read classes, places and passes, so the flows that cover those write the rows here.
/// </summary>
internal static class StudioRows
{
    private static readonly TimeZoneInfo Israel = TimeZoneInfo.FindSystemTimeZoneById("Asia/Jerusalem");

    /// <summary>Today in Israel, the studios' time zone in these flows.</summary>
    public static DateOnly Today => DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, Israel).DateTime);

    public static async Task<Guid> RoomAsync(MigratedDatabase db, Guid organizationId, string name)
    {
        var id = Guid.CreateVersion7();
        await db.AsMasterAsync(
            "INSERT INTO scheduling.rooms (organization_id, id, name, default_capacity, status, created_at, updated_at) VALUES ($1, $2, $3, 10, 'active', now(), now())",
            organizationId, id, name);
        return id;
    }

    public static async Task<Guid> ClassTypeAsync(MigratedDatabase db, Guid organizationId, string name = "יוגה")
    {
        var id = Guid.CreateVersion7();
        await db.AsMasterAsync(
            "INSERT INTO scheduling.class_types (organization_id, id, name, category, color, default_minutes, status, created_at, updated_at) VALUES ($1, $2, $3, 'yoga', 'sage', 60, 'active', now(), now())",
            organizationId, id, name);
        return id;
    }

    /// <summary>A scheduled class at a local date and time in Israel.</summary>
    public static async Task<Guid> SessionAtAsync(
        MigratedDatabase db, Guid organizationId, Guid classTypeId, DateOnly localDate, TimeOnly localStart, int capacity = 10, Guid? instructorMembershipId = null, Guid? roomId = null)
    {
        var startsAt = new DateTimeOffset(TimeZoneInfo.ConvertTimeToUtc(localDate.ToDateTime(localStart), Israel));
        var id = Guid.CreateVersion7();
        await db.AsMasterAsync(
            """
            INSERT INTO scheduling.sessions (organization_id, id, local_date, class_type_id, starts_at, ends_at, instructor_membership_id, room_id, capacity, status, created_at, updated_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'scheduled', now(), now())
            """,
            organizationId, id, localDate, classTypeId, startsAt, startsAt.AddMinutes(60), instructorMembershipId, roomId, capacity);
        return id;
    }

    /// <summary>A scheduled class of its own class type, starting at <paramref name="startsAt"/>.</summary>
    public static async Task<Guid> SessionAsync(MigratedDatabase db, Guid organizationId, DateTimeOffset startsAt, Guid? instructorMembershipId = null)
    {
        var local = TimeZoneInfo.ConvertTime(startsAt, Israel).DateTime;
        var type = await ClassTypeAsync(db, organizationId, "פילאטיס");
        return await SessionAtAsync(db, organizationId, type, DateOnly.FromDateTime(local), TimeOnly.FromDateTime(local), instructorMembershipId: instructorMembershipId);
    }

    /// <summary>An active punch card; listed publicly when <paramref name="listed"/>.</summary>
    public static async Task<Guid> ProductAsync(MigratedDatabase db, Guid organizationId, string name, bool listed = false, int entries = 1, int validDays = 30)
    {
        var id = Guid.CreateVersion7();
        await db.AsMasterAsync(
            "INSERT INTO scheduling.pass_products (organization_id, id, kind, name, entries, valid_days, status, public_listed, created_at, updated_at) VALUES ($1, $2, 'punch_card', $3, $4, $5, 'active', $6, now(), now())",
            organizationId, id, name, entries, validDays, listed);
        return id;
    }

    /// <summary>A pass of the product for the person, from <paramref name="startsOn"/> for the product's days, granted by the owner.</summary>
    public static async Task<Guid> PassAsync(MigratedDatabase db, Guid organizationId, Guid personId, Guid productId, DateOnly startsOn)
    {
        var id = Guid.CreateVersion7();
        await db.AsMasterAsync(
            """
            INSERT INTO scheduling.passes (organization_id, id, person_id, product_id, starts_on, ends_on, entries, status, granted_by, created_at, updated_at)
            SELECT p.organization_id, $3, $4, p.id, $5, $5 + p.valid_days - 1, p.entries, 'active',
                   (SELECT m.id FROM organizations.memberships m WHERE m.organization_id = p.organization_id AND m.role = 'owner' LIMIT 1), now(), now()
            FROM scheduling.pass_products p WHERE p.organization_id = $1 AND p.id = $2
            """,
            organizationId, productId, id, personId, startsOn);
        return id;
    }

    /// <summary>
    /// The person's place in a class, as the booking API left it: `booked` holds a seat, `waitlisted` takes the next
    /// position, `cancelled` holds nothing.
    /// </summary>
    public static async Task<Guid> BookingAsync(MigratedDatabase db, Guid organizationId, Guid sessionId, Guid personId, string status = "booked")
    {
        var id = Guid.CreateVersion7();
        await db.AsMasterAsync(
            """
            INSERT INTO scheduling.bookings (organization_id, id, session_id, person_id, status, waitlist_position, cancel_reason, booked_by, created_at, updated_at)
            SELECT $1, $2, $3, p.id, $5,
                   CASE WHEN $5 = 'waitlisted' THEN (SELECT s.next_waitlist_position FROM scheduling.sessions s WHERE s.organization_id = $1 AND s.id = $3) END,
                   CASE WHEN $5 = 'cancelled' THEN 'self' END,
                   p.membership_id, now(), now()
            FROM people.people p WHERE p.organization_id = $1 AND p.id = $4
            """,
            organizationId, id, sessionId, personId, status);
        await db.AsMasterAsync(
            """
            UPDATE scheduling.sessions
            SET booked_count = booked_count + CASE WHEN $3 = 'booked' THEN 1 ELSE 0 END,
                next_waitlist_position = next_waitlist_position + CASE WHEN $3 = 'waitlisted' THEN 1 ELSE 0 END
            WHERE organization_id = $1 AND id = $2
            """,
            organizationId, sessionId, status);
        return id;
    }

    /// <summary>The member's place in a class, attended, with the link it came from (last touch).</summary>
    public static async Task AttendedBookingAsync(MigratedDatabase db, Guid organizationId, Guid sessionId, Guid membershipId, Guid? sourceLinkId)
    {
        await db.AsMasterAsync(
            """
            INSERT INTO scheduling.bookings (organization_id, id, session_id, person_id, status, booked_by, source_link_id, created_at, updated_at)
            SELECT $1, $2, $3, p.id, 'attended', $4, $5, now(), now() FROM people.people p WHERE p.organization_id = $1 AND p.membership_id = $4
            """,
            organizationId, Guid.CreateVersion7(), sessionId, membershipId, sourceLinkId);
    }

    /// <summary>
    /// A waiting place promoted into the class and the notice the member gets for it, as the booking code wrote it:
    /// the inbox item, the request and the inbox delivery.
    /// </summary>
    public static async Task<Guid> PromotedAsync(MigratedDatabase db, Guid organizationId, Guid sessionId, Guid personId)
    {
        var booking = await BookingAsync(db, organizationId, sessionId, personId);
        await using var unitOfWork = await UnitOfWork.BeginAsync(db, DatabaseRole.Platform, null, null, CancellationToken.None);
        await NotificationRequests.WriteAsync(
            unitOfWork,
            new NotificationRequest(organizationId, personId, "booking.promoted", "booking", booking, new Dictionary<string, Guid> { ["sessionId"] = sessionId, ["bookingId"] = booking }),
            CancellationToken.None);
        await unitOfWork.CommitAsync(CancellationToken.None);
        return booking;
    }
}
