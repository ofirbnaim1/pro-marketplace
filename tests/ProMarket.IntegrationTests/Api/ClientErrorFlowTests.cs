using System.Net;
using System.Net.Http.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using ProMarket.Api.Endpoints;
using ProMarket.Api.Tenancy;
using ProMarket.IntegrationTests.DatabaseMigrator;
using ProMarket.Platform.BuildingBlocks.Persistence;
using Xunit;

namespace ProMarket.IntegrationTests.Api;

/// <summary>
/// The apps' error reporter (PERF-1, docs/19 section 6) through the real API host: anyone may post a report, it is
/// answered 204 with nothing stored, a malformed one is 400, and one address is refused after 30 in an hour.
/// </summary>
public sealed class ClientErrorFlowTests(PostgresFixture postgres) : IClassFixture<PostgresFixture>
{
    private const string TestIpHeader = "X-Test-Client-Ip";

    [Fact]
    public async Task AReport_IsAccepted_Validated_AndLimitedPerAddress()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        PublicRateLimitFilter.Reset();

        var report = new
        {
            app = "client-web",
            kind = "error",
            message = "TypeError: x is undefined (dana.demo@example.com, 050-123-4567)",
            source = "https://app.example.test/assets/index-abc.js?v=1",
            line = 12,
            column = 34,
            path = "/p/demo-kor-hasharon",
            release = "test"
        };

        var first = await PostAsync(client, "/api/v1/public/client-errors", report, "198.51.100.7");
        first.StatusCode.Should().Be(HttpStatusCode.NoContent, await first.Content.ReadAsStringAsync());

        var badApp = await PostAsync(client, "/api/v1/public/client-errors", new { app = "other", kind = "error" }, "198.51.100.7");
        badApp.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await badApp.Content.ReadAsStringAsync()).Should().Contain("client_error.invalid");

        for (var i = 1; i < ClientErrorEndpoints.ReportsPerAddressPerHour; i++)
        {
            (await PostAsync(client, "/api/v1/public/client-errors", report, "198.51.100.7")).StatusCode.Should().Be(HttpStatusCode.NoContent);
        }

        var limited = await PostAsync(client, "/api/v1/public/client-errors", report, "198.51.100.7");
        limited.StatusCode.Should().Be(HttpStatusCode.TooManyRequests);
        (await PostAsync(client, "/api/v1/public/client-errors", report, "198.51.100.8")).StatusCode.Should().Be(HttpStatusCode.NoContent, "another address has its own count");
    }

    private static Task<HttpResponseMessage> PostAsync(HttpClient client, string path, object body, string address)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = JsonContent.Create(body) };
        request.Headers.Add(TestIpHeader, address);
        return client.SendAsync(request);
    }

    private static WebApplicationFactory<Program> Factory(MigratedDatabase db) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseSetting("DATABASE_APP_CONNECTION_STRING", db.ConnectionString(DatabaseRole.Application));
            builder.UseSetting("DATABASE_PLATFORM_CONNECTION_STRING", db.ConnectionString(DatabaseRole.Platform));
            builder.UseSetting("COGNITO_CLIENT_IDS", "customer-client");
            builder.UseSetting("COGNITO_OPERATOR_CLIENT_IDS", "operator-client");
            builder.ConfigureTestServices(services => services.AddSingleton<IStartupFilter, TestClientAddress>());
        });

    /// <summary>The test server has no client address; a test header plays API Gateway's source IP.</summary>
    private sealed class TestClientAddress : IStartupFilter
    {
        public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
        {
            app.Use(async (context, following) =>
            {
                if (context.Request.Headers.TryGetValue(TestIpHeader, out var value) && IPAddress.TryParse(value.ToString(), out var address))
                {
                    context.Connection.RemoteIpAddress = address;
                }

                await following(context);
            });
            next(app);
        };
    }
}
