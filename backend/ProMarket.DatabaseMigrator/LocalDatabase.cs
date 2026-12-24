using Npgsql;

namespace ProMarket.DatabaseMigrator;

/// <summary>
/// Local development helpers of the CLI entry point (Program.cs), used by tools/local/dev-all.mjs so a developer needs
/// no psql: create the database on a fresh server, and run the demo seed files. The deployed Lambda (Function.cs)
/// never calls them.
/// </summary>
public static class LocalDatabase
{
    public static async Task CreateIfMissingAsync(DatabaseEndpoint endpoint, (string Username, string Password) master, CancellationToken cancellationToken)
    {
        await using var connection = new NpgsqlConnection(ConnectionString(endpoint, master, "postgres"));
        await connection.OpenAsync(cancellationToken);
        await using var exists = new NpgsqlCommand("SELECT 1 FROM pg_catalog.pg_database WHERE datname = $1", connection);
        exists.Parameters.Add(new NpgsqlParameter { Value = endpoint.DatabaseName });
        if (await exists.ExecuteScalarAsync(cancellationToken) is not null)
        {
            return;
        }

        await using var create = new NpgsqlCommand($"CREATE DATABASE {new NpgsqlCommandBuilder().QuoteIdentifier(endpoint.DatabaseName)}", connection);
        await create.ExecuteNonQueryAsync(cancellationToken);
        Console.WriteLine($"Created database '{endpoint.DatabaseName}'.");
    }

    /// <summary>`pnpm dev:all --reset` without Docker: drops the local database (its name only, never another).</summary>
    public static async Task DropAsync(DatabaseEndpoint endpoint, (string Username, string Password) master, CancellationToken cancellationToken)
    {
        if (endpoint.Host is not ("localhost" or "127.0.0.1" or "::1"))
        {
            throw new InvalidOperationException("Refusing to drop a database that is not on this machine.");
        }

        await using var connection = new NpgsqlConnection(ConnectionString(endpoint, master, "postgres"));
        await connection.OpenAsync(cancellationToken);
        await using var drop = new NpgsqlCommand($"DROP DATABASE IF EXISTS {new NpgsqlCommandBuilder().QuoteIdentifier(endpoint.DatabaseName)} WITH (FORCE)", connection);
        await drop.ExecuteNonQueryAsync(cancellationToken);
        Console.WriteLine($"Dropped database '{endpoint.DatabaseName}'.");
    }

    public static async Task SeedAsync(DatabaseEndpoint endpoint, (string Username, string Password) master, IEnumerable<string> files, CancellationToken cancellationToken)
    {
        await using var connection = new NpgsqlConnection(ConnectionString(endpoint, master, endpoint.DatabaseName));
        await connection.OpenAsync(cancellationToken);
        await using (var allow = new NpgsqlCommand("SET promarket.allow_demo_seed = 'on'", connection))
        {
            await allow.ExecuteNonQueryAsync(cancellationToken);
        }

        foreach (var file in files)
        {
            // One script per command; no parameters, so Npgsql sends it as is (its own BEGIN/COMMIT included).
            await using var command = new NpgsqlCommand(await File.ReadAllTextAsync(file, cancellationToken), connection) { CommandTimeout = 120 };
            await command.ExecuteNonQueryAsync(cancellationToken);
            Console.WriteLine($"Seeded {Path.GetFileName(file)}.");
        }
    }

    private static string ConnectionString(DatabaseEndpoint endpoint, (string Username, string Password) master, string database) =>
        new NpgsqlConnectionStringBuilder
        {
            Host = endpoint.Host,
            Port = endpoint.Port,
            Database = database,
            Username = master.Username,
            Password = master.Password,
            SslMode = endpoint.SslMode,
            Timeout = 30
        }.ConnectionString;
}
