using DbUp.Engine.Output;
using FluentAssertions;
using Npgsql;
using ProMarket.DatabaseMigrator;
using Xunit;

namespace ProMarket.IntegrationTests.DatabaseMigrator;

/// <summary>
/// Runs the real migrator against PostgreSQL 18, the version Neon runs (status page blockers 2 and
/// 3): role bootstrap as the master user, then DbUp as the least-privileged
/// migrator role, with the journal in the migrator-owned `platform` schema.
/// </summary>
public sealed class MigrationRunnerTests(PostgresFixture postgres) : IClassFixture<PostgresFixture>
{
    private static (string Username, string Password) Role(string name) => (name, Guid.NewGuid().ToString("N"));

    private async Task<(DatabaseEndpoint Endpoint, MigrationResult Result)> MigrateFreshDatabaseAsync()
    {
        var database = await postgres.CreateDatabaseAsync();
        var endpoint = new DatabaseEndpoint(postgres.Host, postgres.Port, database, SslMode.Disable);
        var result = await MigrationRunner.RunAsync(
            endpoint, postgres.Master, Role("promarket_app"), Role("promarket_platform"), Role("promarket_migrator"), new NullUpgradeLog(), CancellationToken.None);
        return (endpoint, result);
    }

    [Fact]
    public async Task RunAsync_OnFreshPostgres18_AppliesEveryScriptAndJournalsThemInPlatformSchema()
    {
        var (endpoint, result) = await MigrateFreshDatabaseAsync();

        result.Successful.Should().BeTrue();
        // The ProMarket baseline replaced Tempo's 0001 to 0045 (docs/57 SR-6); each task's script follows it (0101 and up).
        result.AppliedScripts.Should().Equal(EmbeddedScripts());
        result.AppliedScripts[0].Should().EndWith("0001_baseline.sql");

        await using var connection = postgres.ConnectAsMaster(endpoint.DatabaseName);
        await connection.OpenAsync();

        (await ScalarAsync<string>(connection, "SELECT pg_get_userbyid(nspowner) FROM pg_namespace WHERE nspname = 'platform'"))
            .Should().Be("promarket_migrator", "the migrator owns the schema that holds its journal");
        (await ScalarAsync<long>(connection, "SELECT count(*) FROM platform.schema_versions"))
            .Should().Be(EmbeddedScripts().Length);
        (await ScalarAsync<string>(connection, "SELECT to_regclass('public.schemaversions')::text"))
            .Should().BeNull("DbUp's default journal in public is not used");
        (await ScalarAsync<string>(connection, "SELECT to_regnamespace('scheduling')::text"))
            .Should().BeNull("the studio vertical is not in the baseline");
        (await ScalarAsync<long>(connection, "SELECT count(*) FROM marketplace.trades"))
            .Should().Be(4, "the launch trades are seeded");
    }

    [Fact]
    public async Task RunAsync_Twice_SecondRunAppliesNothing()
    {
        var (endpoint, _) = await MigrateFreshDatabaseAsync();

        var second = await MigrationRunner.RunAsync(
            endpoint, postgres.Master, Role("promarket_app"), Role("promarket_platform"), Role("promarket_migrator"), new NullUpgradeLog(), CancellationToken.None);

        second.Successful.Should().BeTrue();
        second.AppliedScripts.Should().BeEmpty();
    }

    [Fact]
    public async Task RunAsync_AsNonSuperuserMaster_BootstrapsAndMigrates()
    {
        // Neon and Aurora hand out a CREATEROLE master, not a superuser. Role
        // names are cluster-wide, so they are unique to this test: roles made
        // by the superuser in other tests would not be this master's to alter.
        var (database, master) = await postgres.CreateManagedMasterDatabaseAsync();
        var suffix = master.Username["promarket_master_".Length..];
        var endpoint = new DatabaseEndpoint(postgres.Host, postgres.Port, database, SslMode.Disable);

        var result = await MigrationRunner.RunAsync(
            endpoint, master, Role($"promarket_app_{suffix}"), Role($"promarket_platform_{suffix}"), Role($"promarket_migrator_{suffix}"), new NullUpgradeLog(), CancellationToken.None);

        result.Successful.Should().BeTrue();
        result.AppliedScripts.Should().Equal(EmbeddedScripts());

        await using var connection = postgres.ConnectAsMaster(database);
        await connection.OpenAsync();
        (await ScalarAsync<string>(connection, "SELECT pg_get_userbyid(nspowner) FROM pg_namespace WHERE nspname = 'platform'"))
            .Should().Be($"promarket_migrator_{suffix}");
    }

    [Fact]
    public async Task RunAsync_RequiringSslAgainstServerWithoutTls_Fails()
    {
        var database = await postgres.CreateDatabaseAsync();
        var endpoint = new DatabaseEndpoint(postgres.Host, postgres.Port, database, SslMode.Require);

        var run = () => MigrationRunner.RunAsync(
            endpoint, postgres.Master, Role("promarket_app"), Role("promarket_platform"), Role("promarket_migrator"), new NullUpgradeLog(), CancellationToken.None);

        // The endpoint's SSL mode reaches the connection: the deployed
        // migrator's Require is honored, not silently downgraded.
        await run.Should().ThrowAsync<NpgsqlException>();
    }

    private static async Task<T?> ScalarAsync<T>(NpgsqlConnection connection, string sql)
    {
        await using var command = new NpgsqlCommand(sql, connection);
        var value = await command.ExecuteScalarAsync();
        return value is null or DBNull ? default : (T)value;
    }

    /// <summary>Every migration script in the migrator, in the order DbUp applies them (by name).</summary>
    private static string[] EmbeddedScripts() =>
        [.. typeof(ProMarket.DatabaseMigrator.MigrationRunner).Assembly.GetManifestResourceNames()
            .Where(name => name.EndsWith(".sql", StringComparison.Ordinal))
            .Order(StringComparer.Ordinal)];
}
