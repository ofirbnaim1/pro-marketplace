using FluentAssertions;
using Microsoft.AspNetCore.Mvc.Testing;
using ProMarket.Api.Middleware;
using Xunit;

namespace ProMarket.UnitTests.Api;

/// <summary>
/// SEC-2 (docs/security/dast-2026-12.md): every API answer, success or problem, carries the browser hardening headers,
/// and none names the server.
/// </summary>
[Collection(ApiHostGroup.Name)]
public sealed class SecurityHeaderTests(WebApplicationFactory<Program> factory) : IClassFixture<WebApplicationFactory<Program>>
{
    [Theory]
    [InlineData("/api/v1/health")]
    [InlineData("/api/v1/me")]
    [InlineData("/api/v1/organizations/0198f0d4-0000-7000-8000-000000000000/people")]
    [InlineData("/no-such-route")]
    public async Task EveryAnswer_CarriesTheHardeningHeaders(string path)
    {
        var response = await factory.CreateClient().GetAsync(path);

        response.Headers.GetValues("X-Content-Type-Options").Should().Equal("nosniff");
        response.Headers.GetValues("X-Frame-Options").Should().Equal("DENY");
        response.Headers.GetValues("Referrer-Policy").Should().Equal("no-referrer");
        response.Headers.GetValues("Content-Security-Policy").Should().Equal(SecurityHeadersMiddleware.ContentSecurityPolicy);
        response.Headers.Contains("Server").Should().BeFalse();
    }

    [Fact]
    public async Task APlainHttpAnswer_HasNoHsts()
    {
        var response = await factory.CreateClient().GetAsync("/api/v1/health");

        response.Headers.Contains("Strict-Transport-Security").Should().BeFalse();
    }

    [Fact]
    public async Task AnHttpsAnswer_HasHsts()
    {
        var client = factory.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });

        var response = await client.GetAsync("/api/v1/health");

        response.Headers.GetValues("Strict-Transport-Security").Should().Equal("max-age=31536000");
    }
}
