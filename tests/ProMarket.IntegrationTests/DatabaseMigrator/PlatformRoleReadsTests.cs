using DbUp.Engine.Output;
using FluentAssertions;
using Npgsql;
using ProMarket.DatabaseMigrator;
using Xunit;

namespace ProMarket.IntegrationTests.DatabaseMigrator;

/// <summary>
/// SR-16 (#565): `promarket_platform` runs in the API Lambda, so it reads only what its own code reads in `people` and
/// `notifications`: the retention job, the tripwire, the delivery job, the public studio directory and the operator
/// console.
/// </summary>
public sealed class PlatformRoleReadsTests(PostgresFixture postgres) : IClassFixture<PostgresFixture>
{
    private const string InsufficientPrivilege = "42501";

    // Whole tables the platform role reads, by the code that runs as it.
    private static readonly string[] ReadableTables =
    [
        "notifications.account_preferences", // delivery: a customer's switches (migration 0130)
        "notifications.account_push_subscriptions", // delivery: a customer's devices (migration 0130)
        "notifications.announcements", // retention
        "notifications.deliveries", // delivery, retention
        "notifications.inbox_items", // delivery, retention
        "notifications.preferences", // delivery
        "notifications.push_subscriptions", // delivery
        "notifications.quiet_hours", // delivery
        "notifications.requests", // delivery, retention
        "notifications.studio_settings", // delivery
        "notifications.templates", // notification texts
        "notifications.whatsapp_consents", // WhatsApp delivery and the STOP answer (migration 0163)
        "notifications.whatsapp_messages" // WhatsApp delivery, its caps and the status webhook (migration 0163)
    ];

    // Tables the platform role reads only some columns of.
    // user_account_id: the delivery job finds the account behind a customer's person (migration 0130).
    private static readonly string[] PeopleColumns = ["display_name", "id", "membership_id", "organization_id", "status", "user_account_id"];

    [Fact]
    public async Task Platform_ReadsOnlyTheTablesItsCodeReads()
    {
        var database = await MigrateAsync();
        await using var connection = postgres.ConnectAsMaster(database);
        await connection.OpenAsync();

        var tables = await ListAsync(
            connection,
            """
            SELECT n.nspname || '.' || c.relname
            FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname IN ('people', 'notifications') AND c.relkind IN ('r', 'p', 'v')
              AND has_table_privilege('promarket_platform', c.oid, 'SELECT')
            ORDER BY 1
            """);

        tables.Should().Equal(ReadableTables);
    }

    [Fact]
    public async Task Platform_ReadsOnlyThePeopleColumnsItsCodeReads()
    {
        var database = await MigrateAsync();
        await using var connection = postgres.ConnectAsMaster(database);
        await connection.OpenAsync();

        var columns = await ListAsync(
            connection,
            """
            SELECT a.attname
            FROM pg_attribute a
            WHERE a.attrelid = $1::regclass AND a.attnum > 0 AND NOT a.attisdropped
              AND has_column_privilege('promarket_platform', a.attrelid, a.attnum, 'SELECT')
            ORDER BY 1
            """,
            "people.people");

        columns.Should().Equal(PeopleColumns);
    }

    [Theory]
    [InlineData("SELECT count(*) FROM people.contact_points")]
    [InlineData("SELECT count(*) FROM people.consents")]
    [InlineData("SELECT count(*) FROM people.person_notes")]
    [InlineData("SELECT count(*) FROM notifications.preference_versions")]
    [InlineData("SELECT given_name FROM people.people")]
    public async Task Platform_IsRefusedWhatItsCodeDoesNotRead(string sql)
    {
        var database = await MigrateAsync();

        var read = async () =>
        {
            await using var connection = ConnectAsPlatform(database);
            await connection.OpenAsync();
            await using var command = new NpgsqlCommand(sql, connection);
            await command.ExecuteScalarAsync();
        };

        (await read.Should().ThrowAsync<PostgresException>()).Which.SqlState.Should().Be(InsufficientPrivilege);
    }

    private readonly (string Username, string Password) platform = ("promarket_platform", PostgresFixture.RolePassword());

    private async Task<string> MigrateAsync()
    {
        var database = await postgres.CreateDatabaseAsync();
        var result = await MigrationRunner.RunAsync(
            new DatabaseEndpoint(postgres.Host, postgres.Port, database, SslMode.Disable),
            postgres.Master,
            ("promarket_app", PostgresFixture.RolePassword()),
            platform,
            ("promarket_migrator", PostgresFixture.RolePassword()),
            new NullUpgradeLog(),
            CancellationToken.None);
        result.Successful.Should().BeTrue();
        return database;
    }

    private NpgsqlConnection ConnectAsPlatform(string database) =>
        new(new NpgsqlConnectionStringBuilder
        {
            Host = postgres.Host,
            Port = postgres.Port,
            Database = database,
            Username = platform.Username,
            Password = platform.Password,
            SslMode = SslMode.Disable,
            Pooling = false
        }.ConnectionString);

    private static async Task<List<string>> ListAsync(NpgsqlConnection connection, string sql, params object[] parameters)
    {
        await using var command = new NpgsqlCommand(sql, connection);
        foreach (var value in parameters)
        {
            command.Parameters.Add(new NpgsqlParameter { Value = value });
        }

        var values = new List<string>();
        await using var reader = await command.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
            values.Add(reader.GetString(0));
        }

        return values;
    }
}
