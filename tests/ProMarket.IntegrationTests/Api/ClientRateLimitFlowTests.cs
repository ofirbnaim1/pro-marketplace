using FluentAssertions;
using ProMarket.IntegrationTests.DatabaseMigrator;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.RateLimits;
using Xunit;

namespace ProMarket.IntegrationTests.Api;

/// <summary>
/// The per-client counter of board #404 S-A on a migrated PostgreSQL 18: a fixed window held in the database (so every
/// Lambda instance sees the same count), per bucket and client, and the 429 says when to try again. The counters keep
/// a hash, never an address. The inquiry, review and phone routes use it; their flow tests cover the limits.
/// </summary>
public sealed class ClientRateLimitFlowTests(PostgresFixture postgres) : IClassFixture<PostgresFixture>
{
    [Fact]
    public async Task AClient_IsLimitedPerBucket_With429AndRetryAfter_AndOnlyAHashIsKept()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        var limiter = new ClientRateLimiter(db, TimeProvider.System);

        for (var i = 0; i < 3; i++)
        {
            await limiter.HitAsync("test.bucket", "198.51.100.7", 3, CancellationToken.None);
        }

        var limited = await FluentActions.Invoking(() => limiter.HitAsync("test.bucket", "198.51.100.7", 3, CancellationToken.None))
            .Should().ThrowAsync<DomainRuleViolationException>();
        limited.Which.Code.Should().Be("rate_limited");
        limited.Which.RetryAfter!.Value.Should().BeGreaterThan(TimeSpan.Zero).And.BeLessThanOrEqualTo(TimeSpan.FromHours(1));

        await limiter.HitAsync("test.bucket", "203.0.113.20", 3, CancellationToken.None);
        await limiter.HitAsync("other.bucket", "198.51.100.7", 3, CancellationToken.None);

        var keys = await db.AsMasterAsync("SELECT string_agg(encode(client_key, 'escape'), '|') FROM identity.rate_counters") as string;
        keys.Should().NotContain("198.51.100.7").And.NotContain("203.0.113.20");
        (await db.AsMasterAsync("SELECT bool_and(length(client_key) = 32) FROM identity.rate_counters")).Should().Be(true);
    }
}
