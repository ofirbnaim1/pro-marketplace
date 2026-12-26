using System.Net;
using FluentAssertions;
using Microsoft.AspNetCore.Http;
using ProMarket.Api.Tenancy;
using Xunit;

namespace ProMarket.UnitTests.Api;

/// <summary>
/// The public routes' window per address (docs/52 section 5) can't be emptied by a flood of other keys,
/// and behind the edge it counts the viewer, not CloudFront's address (#541 SR-20).
/// </summary>
[Collection(nameof(PublicRateLimitFilterTests))]
public sealed class PublicRateLimitFilterTests : IDisposable
{
    private const string HttpApiHost = "placeholder.execute-api.eu-central-1.amazonaws.com";
    private const string FunctionUrlHost = "abc123.lambda-url.eu-central-1.on.aws";

    private readonly Clock clock = new() { Now = new DateTimeOffset(2026, 11, 1, 10, 0, 5, TimeSpan.Zero) };

    public PublicRateLimitFilterTests() => PublicRateLimitFilter.Reset();

    public void Dispose() => PublicRateLimitFilter.Reset();

    [Fact]
    public async Task AFloodOfOtherAddresses_DoesNotResetACallersWindow()
    {
        var filter = new PublicRateLimitFilter(clock);
        for (var i = 0; i < PublicRateLimitFilter.PerMinute; i++)
        {
            (await StatusAsync(filter, HttpApiHost, "198.51.100.7", null)).Should().Be(StatusCodes.Status200OK);
        }

        for (var i = 0; i <= 10_000; i++)
        {
            await StatusAsync(filter, HttpApiHost, $"10.{i / 65536 % 256}.{i / 256 % 256}.{i % 256}", null);
        }

        (await StatusAsync(filter, HttpApiHost, "198.51.100.7", null)).Should().Be(StatusCodes.Status429TooManyRequests);
    }

    [Fact]
    public async Task AWindowFromAnEarlierMinute_IsForgotten()
    {
        var filter = new PublicRateLimitFilter(clock);
        for (var i = 0; i <= PublicRateLimitFilter.PerMinute; i++)
        {
            await StatusAsync(filter, HttpApiHost, "198.51.100.7", null);
        }

        clock.Now = clock.Now.AddMinutes(1);

        (await StatusAsync(filter, HttpApiHost, "198.51.100.7", null)).Should().Be(StatusCodes.Status200OK);
    }

    [Fact]
    public async Task BehindTheEdge_EachViewerHasItsOwnWindow()
    {
        var filter = new PublicRateLimitFilter(clock);
        for (var i = 0; i <= PublicRateLimitFilter.PerMinute; i++)
        {
            await StatusAsync(filter, FunctionUrlHost, "130.176.1.1", "203.0.113.9:443");
        }

        (await StatusAsync(filter, FunctionUrlHost, "130.176.1.1", "203.0.113.9:443")).Should().Be(StatusCodes.Status429TooManyRequests);
        (await StatusAsync(filter, FunctionUrlHost, "130.176.1.1", "198.51.100.20:443")).Should().Be(StatusCodes.Status200OK, "another viewer behind the same edge address");
    }

    private static async Task<int> StatusAsync(PublicRateLimitFilter filter, string host, string source, string? viewer)
    {
        var context = new DefaultHttpContext();
        context.Request.Host = new HostString(host);
        context.Connection.RemoteIpAddress = IPAddress.Parse(source);
        if (viewer is not null)
        {
            context.Request.Headers[ClientAddress.ViewerHeader] = viewer;
        }

        var result = await filter.InvokeAsync(
            EndpointFilterInvocationContext.Create(context),
            _ => ValueTask.FromResult<object?>(Results.Ok()));
        return result is IStatusCodeHttpResult { StatusCode: { } status } ? status : StatusCodes.Status200OK;
    }

    private sealed class Clock : TimeProvider
    {
        public DateTimeOffset Now { get; set; }

        public override DateTimeOffset GetUtcNow() => Now;
    }
}
