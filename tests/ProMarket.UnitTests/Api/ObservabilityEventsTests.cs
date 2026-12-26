using FluentAssertions;
using ProMarket.Api.Endpoints;
using ProMarket.Api.Middleware;
using Xunit;

namespace ProMarket.UnitTests.Api;

/// <summary>PERF-1: the request line's business events and the client error reporter's scrubbing (docs/19 section 6).</summary>
public sealed class ObservabilityEventsTests
{
    [Theory]
    [InlineData("createInquiry", 201, "inquiry.create.ok")]
    [InlineData("verifyPhoneSignIn", 400, "phone_sign_in.verify.rejected")]
    [InlineData("verifyPhoneSignIn", 429, "phone_sign_in.verify.limited")]
    [InlineData("startPhoneSignIn", 503, "phone_sign_in.start.server_error")]
    [InlineData("receiveBillingWebhook", 400, "billing.webhook.rejected")]
    [InlineData("receiveBillingWebhook", 500, "billing.webhook.server_error")]
    [InlineData("writeReview", 200, "review.write.ok")]
    [InlineData("searchDirectory", 500, "http.server_error")]
    [InlineData(null, 502, "http.server_error")]
    public void EventFor_NamesTheFlowAndItsOutcome(string? endpoint, int status, string expected) =>
        MarketEvents.EventFor(endpoint, status).Should().Be(expected);

    [Theory]
    [InlineData("searchDirectory", 200)]
    [InlineData("getPublicBusiness", 404)]
    [InlineData(null, 401)]
    public void EventFor_IsNull_ForUnlistedEndpointsBelow500(string? endpoint, int status) =>
        MarketEvents.EventFor(endpoint, status).Should().BeNull();

    [Fact]
    public void EveryFlow_IsASafeLowerCaseToken()
    {
        // The metric filters match these as quoted terms; a person's data can never be part of one.
        MarketEvents.Flows.Values.Should().OnlyContain(flow => System.Text.RegularExpressions.Regex.IsMatch(flow, "^[a-z_]+(\\.[a-z_]+)+$"));
    }

    [Theory]
    [InlineData("Failed for dana.demo@example.com", "Failed for [email]")]
    [InlineData("call 050-123-4567 now", "call [number] now")]
    [InlineData("phone +972501234567", "phone [number]")]
    [InlineData("GET https://api.example.test/api/v1/me?token=abc&x=1 failed", "GET https://api.example.test/api/v1/me failed")]
    [InlineData("at /r?t=secretlink", "at /r")]
    [InlineData("Bearer eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9abcdef", "Bearer [token]")]
    [InlineData("Minified React error #418; see docs", "Minified React error #418; see docs")]
    [InlineData("line\u0000two\u202Ethree", "line two three")]
    public void Scrub_RemovesWhatCouldNameAPerson(string input, string expected) =>
        ClientErrorEndpoints.Scrub(input, 300).Should().Be(expected);

    [Fact]
    public void Scrub_CutsLongText_AndTurnsBlankIntoNull()
    {
        ClientErrorEndpoints.Scrub(new string('x', 5000), 300)!.Length.Should().BeLessThanOrEqualTo(300);
        ClientErrorEndpoints.Scrub("   ", 300).Should().BeNull();
        ClientErrorEndpoints.Scrub(null, 300).Should().BeNull();
    }
}
