using System.Reflection;
using FluentAssertions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using ProMarket.Api.DependencyInjection;
using Xunit;

namespace ProMarket.UnitTests.Api;

/// <summary>
/// Layer 1 rules that need no package (ADR-0025): every endpoint states who may
/// call it, and the backend projects only reference downwards. Tenant routes
/// naming a permission are covered in <see cref="PermissionTests"/>.
/// </summary>
[Collection(ApiHostGroup.Name)]
public sealed class ArchitectureTests
{
    /// <summary>Routes anyone may call. Adding one here is a security decision; say why in the PR.</summary>
    private static readonly string[] PublicRoutes =
    [
        "/api/v1/health",
        "/openapi/{documentName}.json",
        // A studio's installable app (docs/35 W-6): its manifest and icons carry its name, brand and slug, no person.
        "/api/v1/public/studios/{slug}/manifest.webmanifest",
        // The public page of docs/37 (MK2): the studio's face, no person (M-14).
        "/api/v1/public/studios/{slug}/",
        "/api/v1/public/studios/{slug}/icons/{size}",
        // The studio's name, accent and logo for its own app (K-WL5, docs/35 W-4); the manifest already shows the first two.
        "/api/v1/public/studios/{slug}/brand",
        // Share links by intent (SK4): where a link leads and an inviter's first name under SL-8; the preview picture
        // as a redirect to the studio's own picture. No other person data.
        "/api/v1/public/studios/{slug}/links/{code}",
        "/api/v1/public/studios/{slug}/cover",
        // The marketplace's trades and cities (docs/52 section 5): global reference data, no person.
        "/api/v1/public/trades",
        "/api/v1/public/cities",
        // A published business page (docs/52 section 5, M-2): the business's own public fields, no person.
        "/api/v1/public/businesses/{slug}",
        // An anonymous count of taps on the page's call and WhatsApp buttons (task CONTACT-1): kind and time only, no person.
        "/api/v1/public/businesses/{slug}/contact-events",
        // Payment provider webhooks (docs/28 section 6.2, M-9): no token, the provider's signature is checked instead.
        "/api/v1/webhooks/billing/{provider}",
        // Meta's WhatsApp webhook (docs/56 section 2.1, M-7): registration (GET, the verify token) and delivery statuses
        // (POST, the app secret's X-Hub-Signature-256); 404 where WhatsApp is not connected.
        "/api/v1/webhooks/whatsapp",
        // The fake provider's hosted page (D-4, M-9): the token is the page's secret; the plan, its price and the
        // business's name only. 404 unless the fake provider is enabled.
        "/api/v1/public/fake-payments/{token}",
        // The directory (docs/54, M-3): the read model's public fields of listed businesses, no person.
        "/api/v1/public/directory",
        "/api/v1/public/directory/counts",
        // The sitemap's slug list (PERF-1): the same listed businesses' public slugs, nothing else.
        "/api/v1/public/directory/slugs",
        // Published reviews (docs/55, M-8): a first name and an initial, never an account or a phone.
        "/api/v1/public/businesses/{slug}/reviews",
        // A review link's business and state, from the token in the link (M-8); no person.
        "/api/v1/public/review-links/preview",
        // Phone sign-in (docs/56 section 3, M-6): sending and checking a code and renewing the session happen before
        // there is a token. Limited per address and per phone; the answers never say whether a phone has an account.
        "/api/v1/auth/phone/start",
        "/api/v1/auth/phone/verify",
        "/api/v1/auth/phone/refresh",
        // The apps' error reporter (PERF-1): takes a scrubbed error text into the log, answers nothing, stores nothing;
        // 120 a minute and 30 an hour per address.
        "/api/v1/public/client-errors"
    ];

    [Fact]
    public void EveryEndpoint_DeclaresAuthorizationOrIsExplicitlyPublic()
    {
        foreach (var endpoint in Endpoints())
        {
            var route = Route(endpoint);
            if (endpoint.Metadata.GetMetadata<IAllowAnonymous>() is not null)
            {
                PublicRoutes.Should().Contain(route, $"{endpoint.DisplayName} allows anonymous callers");
                continue;
            }

            endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>().Should()
                .NotBeEmpty($"{endpoint.DisplayName} must be mapped on a route group or marked AllowAnonymous");
        }
    }

    [Fact]
    public void PublicRoutes_AreMarkedAllowAnonymous()
    {
        var anonymous = Endpoints()
            .Where(e => e.Metadata.GetMetadata<IAllowAnonymous>() is not null)
            .Select(Route);

        anonymous.Distinct().Should().BeEquivalentTo(PublicRoutes, "a route may answer more than one method");
    }

    [Fact]
    public void PlatformRoutes_RequireTheOperatorPolicy()
    {
        var platform = Endpoints().Where(e => Route(e).StartsWith("/api/v1/platform/", StringComparison.Ordinal)).ToList();

        platform.Should().NotBeEmpty();
        foreach (var endpoint in platform)
        {
            endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>()
                .Select(a => a.Policy)
                .Should().Contain(CognitoAuthentication.OperatorPolicy, $"{endpoint.DisplayName} is a platform route");
        }
    }

    [Theory]
    [InlineData("ProMarket.Contracts")]
    [InlineData("ProMarket.Platform", "ProMarket.Contracts")]
    [InlineData("ProMarket.Api", "ProMarket.Contracts", "ProMarket.Platform")]
    [InlineData("ProMarket.Worker", "ProMarket.Contracts", "ProMarket.Platform")]
    public void BackendAssemblies_ReferenceOnlyTheLayersBelow(string assembly, params string[] allowed)
    {
        var references = Assembly.Load(assembly).GetReferencedAssemblies()
            .Select(a => a.Name!)
            .Where(name => name.StartsWith("ProMarket.", StringComparison.Ordinal));

        references.Should().BeSubsetOf(allowed, $"{assembly} must not depend on the API, the worker or the migrator");
    }

    private static List<RouteEndpoint> Endpoints()
    {
        using var api = new TestApi();
        return api.Services.GetServices<EndpointDataSource>()
            .SelectMany(source => source.Endpoints)
            .OfType<RouteEndpoint>()
            .ToList();
    }

    private static string Route(RouteEndpoint endpoint) => "/" + endpoint.RoutePattern.RawText?.TrimStart('/');
}
