namespace ProMarket.Api.Middleware;

/// <summary>
/// Browser hardening headers on every API answer (SEC-2, docs/security/dast-2026-12.md). The API serves JSON to the
/// apps, which read it with fetch; nothing of it is meant to render as a page or sit in a frame. So: no sniffing of a
/// body into HTML, no framing, no referrer, and a CSP that lets an answer opened directly in a browser load nothing.
/// HSTS goes on https answers only (on Lambda behind API Gateway). A route that serves its own HTML (the local
/// sign-in page) sets its own `Content-Security-Policy` first, and that one is kept.
/// </summary>
public sealed class SecurityHeadersMiddleware(RequestDelegate next)
{
    public const string ContentSecurityPolicy = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

    public Task InvokeAsync(HttpContext context)
    {
        context.Response.OnStarting(() =>
        {
            var headers = context.Response.Headers;
            headers.XContentTypeOptions = "nosniff";
            headers.XFrameOptions = "DENY";
            headers["Referrer-Policy"] = "no-referrer";
            if (!headers.ContainsKey("Content-Security-Policy"))
            {
                headers.ContentSecurityPolicy = ContentSecurityPolicy;
            }

            if (context.Request.IsHttps)
            {
                headers.StrictTransportSecurity = "max-age=31536000";
            }

            return Task.CompletedTask;
        });
        return next(context);
    }
}
