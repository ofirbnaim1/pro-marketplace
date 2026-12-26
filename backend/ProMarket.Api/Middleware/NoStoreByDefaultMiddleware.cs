namespace ProMarket.Api.Middleware;

/// <summary>
/// Every answer that doesn't set its own `Cache-Control` gets `private, no-store` (K5, board #404): most answers
/// carry a person's data, and the token travels in `X-ProMarket-Authorization`, which a shared cache doesn't treat like
/// `Authorization`. The public routes set `public` caching themselves.
/// <para>
/// Every answer also gets `X-Content-Type-Options: nosniff` (SEC-1 F-6), so a browser never reads an API answer or a
/// local picture as HTML or script, whatever bytes it holds.
/// </para>
/// </summary>
public sealed class NoStoreByDefaultMiddleware(RequestDelegate next)
{
    public Task InvokeAsync(HttpContext context)
    {
        context.Response.OnStarting(() =>
        {
            context.Response.Headers.XContentTypeOptions = "nosniff";
            if (!context.Response.Headers.ContainsKey("Cache-Control"))
            {
                context.Response.Headers.CacheControl = "private, no-store";
            }

            return Task.CompletedTask;
        });
        return next(context);
    }
}
