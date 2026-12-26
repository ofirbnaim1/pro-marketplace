using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Mvc;
using ProMarket.Api.Tenancy;
using ProMarket.Contracts.Api.Common;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.RateLimits;

namespace ProMarket.Api.Endpoints;

/// <summary>
/// `POST /api/v1/public/client-errors` (PERF-1, docs/19 section 6): the apps' own error reporter instead of a paid
/// error service. Anyone may post (a crash before sign-in is the one most worth knowing about), so it is limited three
/// ways: the public routes' 120 a minute per address, 30 an hour per address here, and at most five a page load in the
/// app. The report is scrubbed before it is logged (emails, long numbers, tokens and the query strings of addresses go) and goes to
/// the API's log only, as one Warning line with `Event` client.error; nothing is stored. 204 either way.
/// </summary>
public static partial class ClientErrorEndpoints
{
    public const int ReportsPerAddressPerHour = 30;
    public const int MaxBodyBytes = 8 * 1024;
    private const int MaxMessage = 300;
    private const int MaxSource = 200;
    private const int MaxRelease = 40;

    private static readonly HashSet<string> Apps = new(StringComparer.Ordinal) { "client-web", "admin-web" };
    private static readonly HashSet<string> Kinds = new(StringComparer.Ordinal) { "error", "unhandledrejection" };

    public static IEndpointRouteBuilder MapClientErrorEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPublicMarketplaceGroup()
            .MapPost("/client-errors", ReportAsync)
            .AllowAnonymous()
            .WithMetadata(new RequestSizeLimitAttribute(MaxBodyBytes))
            .WithName("reportClientError")
            .Produces(StatusCodes.Status204NoContent);
        return endpoints;
    }

    private static async Task<IResult> ReportAsync(
        HttpContext httpContext,
        ClientErrorReportRequest request,
        IClientRateLimiter limiter,
        ILoggerFactory loggers)
    {
        if (httpContext.Request.ContentLength is > MaxBodyBytes)
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "client_error.too_large", "The report is too large.");
        }

        if (request.App is null || !Apps.Contains(request.App) || request.Kind is null || !Kinds.Contains(request.Kind))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "client_error.invalid", "app or kind is not valid.");
        }

        if (ClientAddress.Of(httpContext) is { } address)
        {
            await limiter.HitAsync("client_error.ip", address, ReportsPerAddressPerHour, httpContext.RequestAborted);
        }

        var logger = loggers.CreateLogger("ProMarket.ClientErrors");
#pragma warning disable CA1848, CA1873 // One line on a rare path; LoggerMessage would add a type for nothing.
        logger.LogWarning(
            "Client error reported by {App} ({Kind}): {ErrorMessage} at {ErrorSource}:{Line}:{Column} on {Route}, release {Release}",
            request.App,
            request.Kind,
            Scrub(request.Message, MaxMessage),
            Scrub(request.Source, MaxSource),
            request.Line is >= 0 and < 10_000_000 ? request.Line : null,
            request.Column is >= 0 and < 10_000_000 ? request.Column : null,
            Scrub(request.Path, MaxSource),
            Scrub(request.Release, MaxRelease));
#pragma warning restore CA1848, CA1873
        return Results.NoContent();
    }

    /// <summary>
    /// The text without what could name a person or open an account: query strings and fragments, emails, runs of six
    /// or more digits (phones, ids), long token-like strings, then control characters; cut to <paramref name="max"/>.
    /// </summary>
    public static string? Scrub(string? text, int max)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return null;
        }

        var value = text.Length > 4 * max ? text[..(4 * max)] : text;
        value = QueryString().Replace(value, "$1");
        value = Email().Replace(value, "[email]");
        value = LongToken().Replace(value, "[token]");
        value = LongNumber().Replace(value, "[number]");
        value = Control().Replace(value, " ").Trim();
        return value.Length > max ? value[..max] : value;
    }

    [GeneratedRegex(@"((?:https?://|/)[^\s?#""')]*)[?#][^\s""')]*")]
    private static partial Regex QueryString();

    [GeneratedRegex(@"[^\s@""'<>]+@[^\s@""'<>]+")]
    private static partial Regex Email();

    [GeneratedRegex(@"[A-Za-z0-9_\-]{32,}")]
    private static partial Regex LongToken();

    [GeneratedRegex(@"\+?\d[\d\s\-]{4,}\d")]
    private static partial Regex LongNumber();

    [GeneratedRegex(@"[\p{Cc}\p{Cf}]+")]
    private static partial Regex Control();
}
