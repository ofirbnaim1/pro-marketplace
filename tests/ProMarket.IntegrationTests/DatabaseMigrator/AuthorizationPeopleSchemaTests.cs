using FluentAssertions;
using Npgsql;
using ProMarket.DatabaseMigrator;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using Xunit;

namespace ProMarket.IntegrationTests.DatabaseMigrator;

/// <summary>
/// The authorization and people schema on PostgreSQL 18 (docs/27_Authorization_and_People_LLD.md sections 5 and 11):
/// the seeded system roles, tenant isolation and the self clause, the append-only consent table and the one-owner rule.
/// </summary>
public sealed class AuthorizationPeopleSchemaTests(PostgresFixture postgres) : IClassFixture<PostgresFixture>
{
    private const string InsufficientPrivilege = "42501";
    private const string UniqueViolation = "23505";

    private static readonly Guid OwnerRole = Guid.Parse("00000000-0000-7000-8000-000000000001");
    private static readonly Guid AdminRole = Guid.Parse("00000000-0000-7000-8000-000000000002");
    private static readonly Guid StaffRole = Guid.Parse("00000000-0000-7000-8000-000000000003");
    private static readonly Guid ClientRole = Guid.Parse("00000000-0000-7000-8000-000000000004");

    private static readonly string[] TenantTables =
    [
        "authz.role_assignments", "organizations.ownership_transfers", "people.people", "people.contact_points",
        "people.consents", "people.person_relationships", "people.duplicate_candidates"
    ];

    private readonly Guid ownerUser = Guid.CreateVersion7();
    private readonly Guid clientUser = Guid.CreateVersion7();
    private readonly Guid staffUser = Guid.CreateVersion7();
    private readonly Guid goneUser = Guid.CreateVersion7();
    private readonly Guid tenantA = Guid.CreateVersion7();
    private readonly Guid tenantB = Guid.CreateVersion7();
    private readonly Guid ownerA = Guid.CreateVersion7();
    private readonly Guid clientA = Guid.CreateVersion7();
    private readonly Guid removedA = Guid.CreateVersion7();
    private readonly Guid ownerB = Guid.CreateVersion7();
    private readonly Guid staffB = Guid.CreateVersion7();
    private readonly Guid clientB = Guid.CreateVersion7();

    private sealed record Database(string Name, (string Username, string Password) App, (string Username, string Password) Platform);

    [Fact]
    public async Task SystemRoles_CarryThePhaseOneMatrix()
    {
        var db = await MigrateWithPhaseOneDataAsync();

        await using var connection = postgres.ConnectAsMaster(db.Name);
        await connection.OpenAsync();
        var seeded = await RowsAsync(
            connection,
            "SELECT r.key, p.permission_key FROM authz.roles r JOIN authz.role_permissions p ON p.role_id = r.id WHERE r.is_system",
            reader => (reader.GetString(0), reader.GetString(1)));

        // The baseline seeds exactly the sets the code evaluates with.
        seeded.Should().BeEquivalentTo(SystemRoles.All.SelectMany(role => role.Permissions.Select(key => (role.Key, key))));
    }

    [Fact]
    public async Task App_CanReadButNotChangeSystemRoles()
    {
        var db = await MigrateWithPhaseOneDataAsync();

        await AsAsync(db, db.App, ownerUser, tenantA, async connection =>
        {
            (await CountAsync(connection, "authz.roles")).Should().Be(4);
            (await CountAsync(connection, "authz.role_permissions")).Should().Be(SystemRoles.All.Sum(role => role.Permissions.Count));
            (await ExecuteAsync(connection, "UPDATE authz.roles SET display_name = 'x' WHERE id = $1", OwnerRole)).Should().Be(0);
            (await ExecuteAsync(connection, "DELETE FROM authz.role_permissions WHERE role_id = $1", AdminRole)).Should().Be(0);
        });

        var grant = () => AsAsync(db, db.App, ownerUser, tenantA, connection =>
            ExecuteAsync(connection, "INSERT INTO authz.role_permissions (role_id, permission_key) VALUES ($1, 'roles.manage')", StaffRole));

        (await grant.Should().ThrowAsync<PostgresException>()).Which.SqlState.Should().Be(InsufficientPrivilege);
    }

    [Fact]
    public async Task App_WithTenantA_SeesOnlyTenantAPeopleAndAssignments()
    {
        var db = await MigrateWithPhaseOneDataAsync();

        await AsAsync(db, db.App, ownerUser, tenantA, async connection =>
        {
            (await CountAsync(connection, "authz.role_assignments")).Should().Be(2 + 1, "tenant A's two, plus the caller's own owner assignment in tenant B");
            (await ScalarAsync<long>(connection, "SELECT count(*) FROM people.people WHERE organization_id = $1", tenantB))
                .Should().Be(1, "only the caller's own record in tenant B (the self clause)");
            (await ScalarAsync<long>(connection, "SELECT count(*) FROM people.contact_points WHERE organization_id = $1", tenantB))
                .Should().Be(0);
            (await ExecuteAsync(connection, "UPDATE people.people SET display_name = 'taken' WHERE organization_id = $1", tenantB))
                .Should().Be(0, "the self clause is for reads only");
        });
    }

    [Fact]
    public async Task App_WithoutAnySetting_SeesNoTenantRows()
    {
        var db = await MigrateWithPhaseOneDataAsync();

        await AsAsync(db, db.App, userAccountId: null, organizationId: null, async connection =>
        {
            foreach (var table in TenantTables)
            {
                (await CountAsync(connection, table)).Should().Be(0, $"{table} fails closed without a tenant");
            }

            (await CountAsync(connection, "authz.roles")).Should().Be(4, "system roles are readable by everyone");
        });
    }

    [Fact]
    public async Task App_OnAnAccountRoute_SeesOwnAssignmentsAndPeopleInEveryStudio()
    {
        var db = await MigrateWithPhaseOneDataAsync();

        await AsAsync(db, db.App, clientUser, organizationId: null, async connection =>
        {
            (await RowsAsync(connection, "SELECT membership_id FROM authz.role_assignments", reader => reader.GetGuid(0)))
                .Should().BeEquivalentTo(new[] { clientA, clientB });
            (await RowsAsync(connection, "SELECT membership_id FROM people.people", reader => reader.GetGuid(0)))
                .Should().BeEquivalentTo(new[] { clientA, clientB });
        });
    }

    [Theory]
    [InlineData("UPDATE people.consents SET state = 'granted'")]
    [InlineData("DELETE FROM people.consents")]
    public async Task App_CannotRewriteConsentHistory(string sql)
    {
        var db = await MigrateWithPhaseOneDataAsync();

        var rewrite = () => AsAsync(db, db.App, ownerUser, tenantA, connection => ExecuteAsync(connection, sql));

        (await rewrite.Should().ThrowAsync<PostgresException>()).Which.SqlState.Should().Be(InsufficientPrivilege);
    }

    [Fact]
    public async Task App_CanRecordConsentInItsTenant()
    {
        var db = await MigrateWithPhaseOneDataAsync();

        await AsAsync(db, db.App, clientUser, tenantA, async connection =>
        {
            var person = await ScalarAsync<Guid>(connection, "SELECT id FROM people.people WHERE membership_id = $1", clientA);
            (await ExecuteAsync(
                connection,
                "INSERT INTO people.consents (organization_id, id, person_id, purpose, channel, state, method, text_version, occurred_at) VALUES ($1, $2, $3, 'marketing', 'email', 'granted', 'self', 'v1', now())",
                tenantA,
                Guid.CreateVersion7(),
                person)).Should().Be(1);
        });
    }

    [Fact]
    public async Task OneOwnerPerStudio_IsEnforcedOnAssignments()
    {
        var db = await MigrateWithPhaseOneDataAsync();

        var secondOwner = () => AsAsync(db, db.App, ownerUser, tenantA, connection =>
            ExecuteAsync(
                connection,
                "INSERT INTO authz.role_assignments (organization_id, id, membership_id, role_id, status, created_at, updated_at) VALUES ($1, $2, $3, $4, 'active', now(), now())",
                tenantA,
                Guid.CreateVersion7(),
                clientA,
                OwnerRole));

        (await secondOwner.Should().ThrowAsync<PostgresException>()).Which.SqlState.Should().Be(UniqueViolation);
    }

    [Fact]
    public async Task Platform_ReadsEveryTenantButCannotEditPeople()
    {
        var db = await MigrateWithPhaseOneDataAsync();

        await AsAsync(db, db.Platform, userAccountId: null, organizationId: null, async connection =>
            (await CountAsync(connection, "people.people")).Should().Be(5));

        var edit = () => AsAsync(db, db.Platform, null, null, connection =>
            ExecuteAsync(connection, "UPDATE people.people SET display_name = 'x'"));

        (await edit.Should().ThrowAsync<PostgresException>()).Which.SqlState.Should().Be(InsufficientPrivilege);
    }

    /// <summary>
    /// Migrates, then seeds the rows the API writes: accounts, studios, memberships, and for every live membership
    /// its system role assignment, its person and the person's email. Tenant A: an owner, a client who joined by link
    /// and a removed member. Tenant B: the same owner account, a staff member who accepted an invitation, and the same
    /// client.
    /// </summary>
    private async Task<Database> MigrateWithPhaseOneDataAsync()
    {
        var name = await postgres.CreateDatabaseAsync();
        var app = ("promarket_app", PostgresFixture.RolePassword());
        var platform = ("promarket_platform", PostgresFixture.RolePassword());
        var migrator = ("promarket_migrator", PostgresFixture.RolePassword());
        var endpoint = new DatabaseEndpoint(postgres.Host, postgres.Port, name, SslMode.Disable);

        await MigrationRunner.RunAsync(endpoint, postgres.Master, app, platform, migrator, new NullUpgradeLog(), CancellationToken.None);

        await using (var connection = postgres.ConnectAsMaster(name))
        {
            await connection.OpenAsync();
            foreach (var (user, email, displayName, verified) in new[]
            {
                (ownerUser, "Owner@Example.com", (object)"Owner", true),
                (clientUser, "client@example.com", DBNull.Value, false),
                (staffUser, "staff@example.com", "Staff", true),
                (goneUser, "gone@example.com", "Gone", true)
            })
            {
                await ExecuteAsync(
                    connection,
                    "INSERT INTO identity.user_accounts (id, status, email, email_verified, display_name, identity_synced_at, created_at, updated_at) VALUES ($1, 'active', $2, $3, $4, now(), now(), now())",
                    user, email, verified, displayName);
            }

            foreach (var (tenant, slug) in new[] { (tenantA, "studio-a"), (tenantB, "studio-b") })
            {
                await ExecuteAsync(
                    connection,
                    "INSERT INTO organizations.organizations (id, slug, display_name, status, created_by_user_id, created_at, updated_at) VALUES ($1, $2, $2, 'active', $3, now(), now())",
                    tenant, slug, ownerUser);
            }

            foreach (var (tenant, membership, user, role, status) in new[]
            {
                (tenantA, ownerA, ownerUser, "owner", "active"),
                (tenantA, clientA, clientUser, "client", "active"),
                (tenantA, removedA, goneUser, "staff", "removed"),
                (tenantB, ownerB, ownerUser, "owner", "active"),
                (tenantB, staffB, staffUser, "staff", "active"),
                (tenantB, clientB, clientUser, "client", "suspended")
            })
            {
                await ExecuteAsync(
                    connection,
                    "INSERT INTO organizations.memberships (organization_id, id, user_account_id, role, status, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, now(), now())",
                    tenant, membership, user, role, status);
            }

            await ExecuteAsync(
                connection,
                "INSERT INTO organizations.invitations (organization_id, id, email, role, token_hash, status, expires_at, invited_by_membership_id, accepted_membership_id, created_at, updated_at) VALUES ($1, $2, 'staff@example.com', 'staff', $3, 'accepted', now(), $4, $5, now(), now())",
                tenantB, Guid.CreateVersion7(), new byte[] { 7, 7, 7 }, ownerB, staffB);

            // What the API writes for every live membership: its system role, its person and the person's email.
            await ExecuteAsync(
                connection,
                """
                INSERT INTO authz.role_assignments (organization_id, id, membership_id, role_id, status, created_at, updated_at)
                SELECT m.organization_id, gen_random_uuid(), m.id,
                       CASE m.role WHEN 'owner' THEN $1 WHEN 'admin' THEN $2 WHEN 'staff' THEN $3 ELSE $4 END,
                       'active', now(), now()
                FROM organizations.memberships m WHERE m.status <> 'removed'
                """,
                OwnerRole, AdminRole, StaffRole, ClientRole);
            await ExecuteAsync(
                connection,
                """
                INSERT INTO people.people (organization_id, id, display_name, status, user_account_id, membership_id, source, created_at, updated_at)
                SELECT m.organization_id, gen_random_uuid(), coalesce(nullif(btrim(u.display_name), ''), split_part(u.email, '@', 1)), 'active',
                       u.id, m.id, CASE WHEN m.role = 'owner' THEN 'organization_created' ELSE 'join_link' END, now(), now()
                FROM organizations.memberships m JOIN identity.user_accounts u ON u.id = m.user_account_id
                WHERE m.status <> 'removed'
                """);
            await ExecuteAsync(
                connection,
                """
                INSERT INTO people.contact_points (organization_id, id, person_id, type, value, is_primary, verified, created_at, updated_at)
                SELECT p.organization_id, gen_random_uuid(), p.id, 'email', lower(u.email), true, u.email_verified, now(), now()
                FROM people.people p JOIN identity.user_accounts u ON u.id = p.user_account_id
                """);
        }

        return new Database(name, app, platform);
    }

    /// <summary>One transaction as the given runtime role, with the two RLS settings, as the API runs.</summary>
    private async Task AsAsync(
        Database db,
        (string Username, string Password) role,
        Guid? userAccountId,
        Guid? organizationId,
        Func<NpgsqlConnection, Task> work)
    {
        var builder = new NpgsqlConnectionStringBuilder
        {
            Host = postgres.Host,
            Port = postgres.Port,
            Database = db.Name,
            Username = role.Username,
            Password = role.Password,
            SslMode = SslMode.Disable,
            Pooling = false
        };

        await using var connection = new NpgsqlConnection(builder.ConnectionString);
        await connection.OpenAsync();
        await using var transaction = await connection.BeginTransactionAsync();
        await ExecuteAsync(
            connection,
            "SELECT set_config('app.user_account_id', $1, true), set_config('app.organization_id', $2, true)",
            userAccountId?.ToString() ?? string.Empty,
            organizationId?.ToString() ?? string.Empty);
        await work(connection);
        await transaction.CommitAsync();
    }

    private static Task<long> CountAsync(NpgsqlConnection connection, string table) =>
        ScalarAsync<long>(connection, $"SELECT count(*) FROM {table}");

    private static async Task<T> ScalarAsync<T>(NpgsqlConnection connection, string sql, params object[] parameters)
    {
        await using var command = Command(connection, sql, parameters);
        return (T)(await command.ExecuteScalarAsync())!;
    }

    private static async Task<int> ExecuteAsync(NpgsqlConnection connection, string sql, params object[] parameters)
    {
        await using var command = Command(connection, sql, parameters);
        return await command.ExecuteNonQueryAsync();
    }

    private static async Task<List<T>> RowsAsync<T>(NpgsqlConnection connection, string sql, Func<NpgsqlDataReader, T> read)
    {
        await using var command = Command(connection, sql, []);
        await using var reader = await command.ExecuteReaderAsync();
        var rows = new List<T>();
        while (await reader.ReadAsync())
        {
            rows.Add(read(reader));
        }

        return rows;
    }

    private static NpgsqlCommand Command(NpgsqlConnection connection, string sql, object[] parameters)
    {
        var command = new NpgsqlCommand(sql, connection);
        foreach (var value in parameters)
        {
            command.Parameters.Add(new NpgsqlParameter { Value = value });
        }

        return command;
    }
}
