using Npgsql;
using Testcontainers.PostgreSql;
using Xunit;

namespace ProMarket.IntegrationTests.DatabaseMigrator;

/// <summary>
/// One PostgreSQL 18 container for the migrator tests, the same major
/// version as the docker-compose database and Neon (ADR-0022).
/// Each test creates its own database, so tests stay independent while
/// sharing one container.
/// Where Docker is not available, set PROMARKET_TEST_POSTGRES to the
/// connection string of a PostgreSQL 18 superuser and the tests use that
/// server instead of starting a container.
/// </summary>
public sealed class PostgresFixture : IAsyncLifetime
{
    private static readonly string? ExternalConnectionString =
        Environment.GetEnvironmentVariable("PROMARKET_TEST_POSTGRES") is { Length: > 0 } value ? value : null;

    private readonly PostgreSqlContainer? container =
        ExternalConnectionString is null ? new PostgreSqlBuilder("postgres:18-alpine").Build() : null;

    public string Host => container?.Hostname ?? new NpgsqlConnectionStringBuilder(ExternalConnectionString).Host!;

    public int Port => container?.GetMappedPublicPort(PostgreSqlBuilder.PostgreSqlPort)
        ?? new NpgsqlConnectionStringBuilder(ExternalConnectionString).Port;

    /// <summary>
    /// A password for a runtime role. The roles are cluster-wide, so on a shared
    /// external server every database must use the same password, or one test
    /// class would lock out another's open connections.
    /// </summary>
    public static string RolePassword() =>
        ExternalConnectionString is null ? Guid.NewGuid().ToString("N") : "0123456789abcdef0123456789abcdef";

    private string ServerConnectionString => container?.GetConnectionString() ?? ExternalConnectionString!;

    /// <summary>The container's superuser, which plays the master (bootstrap) user.</summary>
    public (string Username, string Password) Master
    {
        get
        {
            var builder = new NpgsqlConnectionStringBuilder(ServerConnectionString);
            return (builder.Username!, builder.Password!);
        }
    }

    public Task InitializeAsync() => container?.StartAsync() ?? Task.CompletedTask;

    public Task DisposeAsync() => container?.DisposeAsync().AsTask() ?? Task.CompletedTask;

    public async Task<string> CreateDatabaseAsync()
    {
        var name = $"promarket_{Guid.NewGuid():N}";
        await using var connection = new NpgsqlConnection(ServerConnectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand($"CREATE DATABASE {name}", connection);
        await command.ExecuteNonQueryAsync();
        return name;
    }

    /// <summary>
    /// A master user shaped like a managed service's (Aurora's rds_superuser,
    /// Neon's neondb_owner): CREATEROLE and owner of its database, but not a
    /// superuser.
    /// </summary>
    public async Task<(string Database, (string Username, string Password) Master)> CreateManagedMasterDatabaseAsync()
    {
        var suffix = Guid.NewGuid().ToString("N")[..8];
        var master = ($"promarket_master_{suffix}", Guid.NewGuid().ToString("N"));
        var database = $"promarket_{suffix}";

        await using var connection = new NpgsqlConnection(ServerConnectionString);
        await connection.OpenAsync();
        foreach (var sql in new[]
        {
            $"CREATE ROLE {master.Item1} LOGIN CREATEROLE PASSWORD '{master.Item2}'",
            $"CREATE DATABASE {database} OWNER {master.Item1}"
        })
        {
            await using var command = new NpgsqlCommand(sql, connection);
            await command.ExecuteNonQueryAsync();
        }

        return (database, master);
    }

    public NpgsqlConnection ConnectAsMaster(string database)
    {
        var builder = new NpgsqlConnectionStringBuilder(ServerConnectionString) { Database = database };
        return new NpgsqlConnection(builder.ConnectionString);
    }
}
