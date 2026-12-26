namespace ProMarket.Contracts.Api.Common;

/// <summary>
/// `ClientErrorReport`: one uncaught error in an app (PERF-1). `app` is client-web or admin-web, `kind` error or
/// unhandledrejection; the rest is free text the API scrubs before it logs it, and nothing is stored.
/// </summary>
public sealed record ClientErrorReportRequest(
    string? App,
    string? Kind,
    string? Message,
    string? Source,
    int? Line,
    int? Column,
    string? Path,
    string? Release);
