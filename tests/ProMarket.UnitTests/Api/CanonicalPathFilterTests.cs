using FluentAssertions;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Routing.Patterns;
using ProMarket.Api.Tenancy;
using Xunit;

namespace ProMarket.UnitTests.Api;

/// <summary>#560 SR-8: a public route is served only at its own spelling; parameter values keep whatever case they have.</summary>
public sealed class CanonicalPathFilterTests
{
    private static readonly RoutePattern Link = RoutePatternFactory.Parse("/api/v1/public/businesses/{slug}/links/{code}");
    private static readonly RoutePattern Manifest = RoutePatternFactory.Parse("/api/v1/public/businesses/{slug}/manifest.webmanifest");

    [Theory]
    [InlineData("/api/v1/public/businesses/neshima/links/AbC-12_x", true)]
    [InlineData("/api/v1/public/businesses/neshima/links/AbC-12_x/", false)]
    [InlineData("/api/v1/%70ublic/studios/neshima/links/abc", false)]
    [InlineData("/api/v1/public/businesses/ne%73hima/links/abc", true)]
    [InlineData("/api/v1/public/businesses/NESHIMA/links/abc", true)]
    [InlineData("/api/v1/PUBLIC/studios/neshima/links/abc", false)]
    [InlineData("/Api/v1/public/businesses/neshima/links/abc", false)]
    [InlineData("/api/v1/public/businesses/neshima/Links/abc", false)]
    public void OnlyTheLiteralSegments_MustBeAsWritten(string path, bool canonical) =>
        CanonicalPathFilter.IsCanonical(Link, path).Should().Be(canonical);

    [Fact]
    public void ALiteralWithADot_IsComparedWhole() =>
        (CanonicalPathFilter.IsCanonical(Manifest, "/api/v1/public/businesses/x/manifest.webmanifest"),
         CanonicalPathFilter.IsCanonical(Manifest, "/api/v1/public/businesses/x/Manifest.webmanifest"))
            .Should().Be((true, false));

    [Fact]
    public void ThePathAsSent_IsChecked_NotTheDecodedOne()
    {
        var context = new DefaultHttpContext();
        context.Request.Path = "/api/v1/public/businesses/x/links/abc";
        context.Features.Get<IHttpRequestFeature>()!.RawTarget = "/api/v1/%70ublic/studios/x/links/abc?utm=1";

        CanonicalPathFilter.SentPath(context).Should().Be("/api/v1/%70ublic/studios/x/links/abc");
    }

    [Fact]
    public void WithoutARawTarget_TheDecodedPathIsChecked()
    {
        var context = new DefaultHttpContext();
        context.Request.Path = "/api/v1/public/businesses/x/links/abc";
        context.Features.Get<IHttpRequestFeature>()!.RawTarget = "";

        CanonicalPathFilter.SentPath(context).Should().Be("/api/v1/public/businesses/x/links/abc");
    }
}
