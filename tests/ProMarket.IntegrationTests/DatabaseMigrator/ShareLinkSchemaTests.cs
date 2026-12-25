using FluentAssertions;
using Npgsql;
using ProMarket.Platform.BuildingBlocks.Persistence;
using Xunit;

namespace ProMarket.IntegrationTests.DatabaseMigrator;

/// <summary>
/// Share links on PostgreSQL 18 (board #404, SL-1, SL-8): a link leads to the page and nothing else (the
/// class and offer targets went with the scheduling module, docs/57 SR-6), and a member may switch only her name on her
/// own link.
/// </summary>
public sealed class ShareLinkSchemaTests(PostgresFixture postgres) : IClassFixture<PostgresFixture>
{
    private const string CheckViolation = "23514";
    private const string InsufficientPrivilege = "42501";

    [Fact]
    public async Task ALink_LeadsToThePage()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var a = await StudioAsync(db, "studio-a");

        await LinkAsync(db, a, "schedule");

        (await FailsAsync(() => LinkAsync(db, a, "session"))).Should().Be(CheckViolation, "classes are gone");
        (await FailsAsync(() => LinkAsync(db, a, "offer"))).Should().Be(CheckViolation, "products are gone");
        (await FailsAsync(() => LinkAsync(db, a, "prices"))).Should().Be(CheckViolation, "the prices page is gone");
        (await FailsAsync(() => LinkAsync(db, a, "everything"))).Should().Be(CheckViolation);
    }

    [Fact]
    public async Task TheApp_SwitchesOnlyTheNameOnALink()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var a = await StudioAsync(db, "studio-a");
        var link = await LinkAsync(db, a, "schedule");
        (await db.AsMasterAsync("SELECT show_name FROM marketing.links WHERE id = $1", link)).Should().Be(true, "SL-8: on by default");

        await AsAppAsync(db, a.Id, async connection =>
        {
            (await ExecuteAsync(connection, $"UPDATE marketing.links SET show_name = false WHERE id = '{link}'")).Should().Be(1);
        });
        (await db.AsMasterAsync("SELECT show_name FROM marketing.links WHERE id = $1", link)).Should().Be(false);

        var retarget = () => AsAppAsync(db, a.Id, connection => ExecuteAsync(connection, $"UPDATE marketing.links SET target_kind = 'schedule' WHERE id = '{link}'"));
        (await retarget.Should().ThrowAsync<PostgresException>()).Which.SqlState.Should().Be(InsufficientPrivilege, "a link's target never changes");
    }

    private sealed record Studio(Guid Id, Guid Membership);

    private static async Task<Studio> StudioAsync(MigratedDatabase db, string slug)
    {
        var user = Guid.CreateVersion7();
        var org = Guid.CreateVersion7();
        var membership = Guid.CreateVersion7();

        await db.AsMasterAsync("INSERT INTO identity.user_accounts (id, status, email, email_verified, identity_synced_at, created_at, updated_at) VALUES ($1, 'active', $2, true, now(), now(), now())", user, $"{slug}@example.com");
        await db.AsMasterAsync("INSERT INTO organizations.organizations (id, slug, display_name, status, created_by_user_id, created_at, updated_at) VALUES ($1, $2, $2, 'active', $3, now(), now())", org, slug, user);
        await db.AsMasterAsync("INSERT INTO organizations.memberships (organization_id, id, user_account_id, role, status, created_at, updated_at) VALUES ($1, $2, $3, 'owner', 'active', now(), now())", org, membership, user);
        return new Studio(org, membership);
    }

    private static async Task<Guid> LinkAsync(MigratedDatabase db, Studio studio, string kind)
    {
        var id = Guid.CreateVersion7();
        await db.AsMasterAsync(
            "INSERT INTO marketing.links (organization_id, id, code, channel, target_kind, created_by, created_at) VALUES ($1, $2, $3, 'story', $4, $5, now())",
            studio.Id, id, id.ToString("N")[^8..], kind, studio.Membership);
        return id;
    }

    private static async Task<string?> FailsAsync(Func<Task> act)
    {
        try
        {
            await act();
            return null;
        }
        catch (PostgresException error)
        {
            return error.SqlState;
        }
    }

    private static async Task AsAppAsync(MigratedDatabase db, Guid? organizationId, Func<NpgsqlConnection, Task> work)
    {
        await using var connection = new NpgsqlConnection(db.ConnectionString(DatabaseRole.Application));
        await connection.OpenAsync();
        await using var transaction = await connection.BeginTransactionAsync();
        await ExecuteAsync(connection, $"SELECT set_config('app.organization_id', '{organizationId?.ToString() ?? string.Empty}', true)");
        await work(connection);
        await transaction.CommitAsync();
    }

    private static async Task<int> ExecuteAsync(NpgsqlConnection connection, string sql)
    {
        await using var command = new NpgsqlCommand(sql, connection);
        return await command.ExecuteNonQueryAsync();
    }
}
