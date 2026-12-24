using DbUp.Engine.Output;
using Npgsql;
using ProMarket.DatabaseMigrator;
using ProMarket.Platform.BuildingBlocks.Persistence;

namespace ProMarket.IntegrationTests.DatabaseMigrator;

/// <summary>
/// A fresh database on the fixture's container, migrated with every script,
/// and data sources that connect as the real runtime roles.
/// </summary>
public sealed class MigratedDatabase : IDataSourceProvider, IAsyncDisposable
{
    private readonly PostgresFixture postgres;
    private readonly (string Username, string Password) app;
    private readonly (string Username, string Password) platform;
    private readonly Dictionary<DatabaseRole, NpgsqlDataSource> dataSources = [];

    private MigratedDatabase(PostgresFixture postgres, string name, (string, string) app, (string, string) platform)
    {
        this.postgres = postgres;
        Name = name;
        this.app = app;
        this.platform = platform;
    }

    public string Name { get; }

    public static async Task<MigratedDatabase> CreateAsync(PostgresFixture postgres)
    {
        var name = await postgres.CreateDatabaseAsync();
        var app = ("promarket_app", PostgresFixture.RolePassword());
        var platform = ("promarket_platform", PostgresFixture.RolePassword());

        await MigrationRunner.RunAsync(
            new DatabaseEndpoint(postgres.Host, postgres.Port, name, SslMode.Disable),
            postgres.Master,
            app,
            platform,
            ("promarket_migrator", PostgresFixture.RolePassword()),
            new NullUpgradeLog(),
            CancellationToken.None);

        return new MigratedDatabase(postgres, name, app, platform);
    }

    /// <summary>
    /// Runs statements as the container's superuser, which bypasses row-level
    /// security. Positional parameters allow one statement per call.
    /// </summary>
    public async Task<object?> AsMasterAsync(string sql, params object?[] values)
    {
        await using var connection = postgres.ConnectAsMaster(Name);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(sql, connection);
        foreach (var value in values)
        {
            command.Parameters.Add(new NpgsqlParameter { Value = value ?? DBNull.Value });
        }

        return await command.ExecuteScalarAsync();
    }

    /// <summary>How the given runtime role connects to this database.</summary>
    public string ConnectionString(DatabaseRole role)
    {
        var (username, password) = role == DatabaseRole.Application ? app : platform;
        return new NpgsqlConnectionStringBuilder
        {
            Host = postgres.Host,
            Port = postgres.Port,
            Database = Name,
            Username = username,
            Password = password,
            SslMode = SslMode.Disable,
            MaxPoolSize = 4
        }.ConnectionString;
    }

    public ValueTask<NpgsqlDataSource> GetAsync(DatabaseRole role, CancellationToken cancellationToken)
    {
        lock (dataSources)
        {
            if (!dataSources.TryGetValue(role, out var dataSource))
            {
                dataSource = NpgsqlDataSource.Create(ConnectionString(role));
                dataSources[role] = dataSource;
            }

            return ValueTask.FromResult(dataSource);
        }
    }

    public async ValueTask DisposeAsync()
    {
        foreach (var dataSource in dataSources.Values)
        {
            await dataSource.DisposeAsync();
        }
    }
}

/// <summary>Discards DbUp's log lines in tests.</summary>
public sealed class NullUpgradeLog : IUpgradeLog
{
    public void LogTrace(string format, params object[] args) { }

    public void LogDebug(string format, params object[] args) { }

    public void LogInformation(string format, params object[] args) { }

    public void LogWarning(string format, params object[] args) { }

    public void LogError(string format, params object[] args) { }

    public void LogError(Exception ex, string format, params object[] args) { }
}
