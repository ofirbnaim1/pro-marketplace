namespace ProMarket.Platform.BuildingBlocks.Tenancy;

/// <summary>
/// The Phase 2 permission catalog (docs/27_Authorization_and_People_LLD.md
/// section 3.1). A key never changes meaning; the database stores keys as text
/// and the baseline migration seeds the system roles with these sets.
/// </summary>
public static class Permissions
{
    public const string OrganizationView = "organization.view";
    public const string OrganizationSettingsManage = "organization.settings.manage";
    public const string MembersView = "members.view";
    public const string MembersInviteStaff = "members.invite.staff";
    public const string MembersInviteAdmin = "members.invite.admin";
    public const string MembersManage = "members.manage";
    public const string RolesManage = "roles.manage";
    public const string AuditView = "audit.view";
    public const string PeopleView = "people.view";
    public const string PeopleManage = "people.manage";
    public const string PeopleMerge = "people.merge";
    public const string PeopleExport = "people.export";
    public const string PeopleErase = "people.erase";
    public const string ConsentManage = "consent.manage";
    public const string OwnershipTransfer = "ownership.transfer";

    // Thin billing (docs/28 section 8).
    public const string BillingView = "billing.view";
    public const string BillingManage = "billing.manage";

    // Owner reports (docs/32 section 3) for the owner and admin roles.
    public const string ReportsView = "reports.view";

    // Member import from a file (docs/34 section 3) for the owner and admin roles.
    public const string PeopleImport = "people.import";

    // Tags and staff notes (docs/34 section 3).
    public const string PeopleTagsManage = "people.tags.manage";
    public const string PeopleNotesView = "people.notes.view";
    public const string PeopleNotesManage = "people.notes.manage";
    public const string PeopleNotesModerate = "people.notes.moderate";

    // Share links (docs/37 section 5) for owner and admin.
    public const string MarketingPublish = "marketing.publish";

    // The business page in the marketplace (docs/52 section 4) for the owner role only.
    public const string MarketplacePageEdit = "marketplace.page.edit";

    // The business's reviews (docs/52 section 4, docs/55), seeded by migration 0108 for the owner role only: read them,
    // reply once, report one, and send review requests.
    public const string MarketplaceReviewsReply = "marketplace.reviews.reply";

    // The business's inquiries and their chat (docs/56 section 1), seeded by migration 0105 for owner, admin and staff.
    public const string InquiriesManage = "inquiries.manage";

    // The owner's copy of the business's data (task PRIV-1, privacy), seeded by migration 0150 for the owner role only.
    public const string BusinessExport = "business.export";

    /// <summary>Every key with what it allows, for the role screen (`GET /permissions`).</summary>
    public static readonly IReadOnlyDictionary<string, string> Catalog = new Dictionary<string, string>
    {
        [OrganizationView] = "Read the studio",
        [OrganizationSettingsManage] = "Edit the studio's name, locale and time zone",
        [MembersView] = "List members",
        [MembersInviteStaff] = "Invite staff and clients, manage the join link",
        [MembersInviteAdmin] = "Invite admins",
        [MembersManage] = "Change a member's status and assign roles weaker than your own",
        [RolesManage] = "Create and edit custom roles, assign any role but owner",
        [AuditView] = "Read the studio's audit log",
        [PeopleView] = "List and read person records",
        [PeopleManage] = "Create and edit people, contact points and relationships",
        [PeopleMerge] = "Resolve duplicate people",
        [PeopleExport] = "Export one person's data",
        [PeopleErase] = "Anonymize a person",
        [ConsentManage] = "Record consent on someone's behalf",
        [OwnershipTransfer] = "Start an owner transfer",
        [BillingView] = "See the studio's plan and billing details",
        [BillingManage] = "Change the studio's billing details",
        [ReportsView] = "See the studio's reports",
        [PeopleImport] = "Import people from a file",
        [PeopleTagsManage] = "Create, rename and delete the studio's tags",
        [PeopleNotesView] = "Read staff notes on people",
        [PeopleNotesManage] = "Add staff notes and delete your own",
        [PeopleNotesModerate] = "Delete anyone's staff note",
        [MarketingPublish] = "Make the studio's share links",
        [MarketplacePageEdit] = "Edit the business page, its trades and service cities",
        [MarketplaceReviewsReply] = "Read the business's reviews, reply, report one and send review requests",
        [InquiriesManage] = "Read and answer the business's inquiries, and set their status",
        [BusinessExport] = "Download a copy of all the business's data"
    };
}

/// <summary>One of the four roles every studio has (docs/27 section 3.2), with its fixed id from the baseline migration.</summary>
public sealed record SystemRole(Guid Id, MembershipRole Role, string Key, string DisplayName, IReadOnlySet<string> Permissions);

public static class SystemRoles
{
    public static readonly SystemRole Owner = new(
        Guid.Parse("00000000-0000-7000-8000-000000000001"),
        MembershipRole.Owner,
        "owner",
        "בעלים",
        Permissions.Catalog.Keys.ToHashSet());

    public static readonly SystemRole Admin = new(
        Guid.Parse("00000000-0000-7000-8000-000000000002"),
        MembershipRole.Admin,
        "admin",
        "מנהל",
        new HashSet<string>
        {
            Permissions.OrganizationView, Permissions.OrganizationSettingsManage, Permissions.MembersView,
            Permissions.MembersInviteStaff, Permissions.MembersManage, Permissions.AuditView, Permissions.PeopleView,
            Permissions.PeopleManage, Permissions.PeopleMerge, Permissions.PeopleExport, Permissions.ConsentManage,
            Permissions.BillingView, Permissions.ReportsView, Permissions.PeopleImport, Permissions.PeopleTagsManage,
            Permissions.PeopleNotesView, Permissions.PeopleNotesManage, Permissions.PeopleNotesModerate, Permissions.MarketingPublish,
            Permissions.InquiriesManage
        });

    public static readonly SystemRole Staff = new(
        Guid.Parse("00000000-0000-7000-8000-000000000003"),
        MembershipRole.Staff,
        "staff",
        "צוות",
        new HashSet<string>
        {
            Permissions.OrganizationView, Permissions.MembersView, Permissions.PeopleView, Permissions.PeopleManage,
            Permissions.PeopleNotesView, Permissions.PeopleNotesManage, Permissions.InquiriesManage
        });

    public static readonly SystemRole Client = new(
        Guid.Parse("00000000-0000-7000-8000-000000000004"),
        MembershipRole.Client,
        "client",
        "מתאמן",
        new HashSet<string> { Permissions.OrganizationView });

    public static readonly IReadOnlyList<SystemRole> All = [Owner, Admin, Staff, Client];

    public static SystemRole Of(MembershipRole role) => role switch
    {
        MembershipRole.Owner => Owner,
        MembershipRole.Admin => Admin,
        MembershipRole.Staff => Staff,
        _ => Client
    };
}

/// <summary>A role as `RoleSummary` in the contract.</summary>
public sealed record RoleSummary(Guid Id, string Key, string DisplayName, bool IsSystem)
{
    public static RoleSummary Of(SystemRole role) => new(role.Id, role.Key, role.DisplayName, true);
}

/// <summary>A pending owner transfer as one side of it sees it in `GET /me`.</summary>
public sealed record PendingOwnershipTransfer(Guid Id, string Direction, DateTimeOffset ExpiresAt);
