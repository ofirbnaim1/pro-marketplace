using System.Net;
using System.Text.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace ProMarket.UnitTests.Api;

/// <summary>
/// SEC-2 F-6 (docs/security/dast-2026-12.md): the generated OpenAPI document is served, anonymously, as JSON. It used
/// to answer 500 because a schema example could not be serialized.
/// </summary>
[Collection(ApiHostGroup.Name)]
public sealed class OpenApiDocumentTests(WebApplicationFactory<Program> factory) : IClassFixture<WebApplicationFactory<Program>>
{
    [Fact]
    public async Task TheGeneratedDocument_IsServed()
    {
        var response = await factory.CreateClient().GetAsync("/openapi/v1.json");
        var body = await response.Content.ReadAsStringAsync();

        response.StatusCode.Should().Be(HttpStatusCode.OK, body);
        using var document = JsonDocument.Parse(body);
        document.RootElement.GetProperty("paths").EnumerateObject().Should().Contain(p => p.Name == "/api/v1/health");
    }
}
