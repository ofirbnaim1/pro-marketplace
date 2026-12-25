using System.Net.Http.Json;
using System.Text.Json.Serialization;
using Amazon.SimpleSystemsManagement;
using Amazon.SimpleSystemsManagement.Model;
using ProMarket.Api.DependencyInjection;
using ProMarket.Api.Tenancy;
using ProMarket.Platform.BuildingBlocks.Errors;

namespace ProMarket.Api.Abuse;

/// <summary>
/// Cloudflare Turnstile (free) on the abuse-prone public forms (OPS-1): a phone code request, an inquiry, a review and
/// opening a business. The browser's widget makes a token and sends it in the <see cref="HeaderName"/> header; the API
/// checks it with Cloudflare's Siteverify before any work, so a script that skips the page gets 400 `captcha.required`.
/// <list type="bullet">
///   <item>`TURNSTILE_SECRET_PARAMETER`: name of the SSM SecureString with the widget's secret key (a human writes it).
///   `TURNSTILE_SECRET` holds the secret itself, for tests and for local tries with Cloudflare's documented test keys.</item>
///   <item>Deployed (on Lambda, or with `PROMARKET_ENVIRONMENT` other than `local`), no secret means every protected
///   route answers 503 `captcha.unavailable`: it fails closed and never skips the check.</item>
///   <item>The only bypass is <see cref="LocalBypass"/>: not deployed and no secret configured at all. It is computed
///   once at startup from the same test phone sign-in uses for its local code sender, so it cannot be switched on by
///   a setting in a deployed environment.</item>
/// </list>
/// </summary>
public sealed record TurnstileSettings(string? Secret, string? SecretParameter, bool LocalBypass)
{
    public const string HeaderName = "X-Turnstile-Token";

    public static TurnstileSettings From(IConfiguration configuration)
    {
        var secret = configuration["TURNSTILE_SECRET"] is { Length: > 0 } inline ? inline : null;
        var parameter = configuration["TURNSTILE_SECRET_PARAMETER"] is { Length: > 0 } name ? name : null;
        var bypass = !PhoneSignInRegistration.IsDeployed(configuration) && secret is null && parameter is null;
        return new TurnstileSettings(secret, parameter, bypass);
    }
}

public interface ITurnstileVerifier
{
    /// <summary>Returns when <paramref name="token"/> is a fresh, valid token; otherwise throws 400 `captcha.required` or `captcha.failed`, or 503 `captcha.unavailable`.</summary>
    Task VerifyAsync(string? token, string? clientAddress, CancellationToken cancellationToken);
}

public sealed class TurnstileVerifier(HttpClient http, TurnstileSettings settings, Serilog.ILogger log) : ITurnstileVerifier, IDisposable
{
#pragma warning disable S1075 // Cloudflare's one documented Siteverify endpoint; a test never calls it.
    public const string SiteVerifyUrl = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
#pragma warning restore S1075
    private const int MaxTokenLength = 2048;

    private readonly SemaphoreSlim gate = new(1, 1);
    private string? secret;
    private DateTimeOffset nextTry = DateTimeOffset.MinValue;

    public void Dispose() => gate.Dispose();

    public async Task VerifyAsync(string? token, string? clientAddress, CancellationToken cancellationToken)
    {
        if (settings.LocalBypass)
        {
            return;
        }

        var key = await SecretAsync(cancellationToken)
            ?? throw new DomainRuleViolationException(ViolationKind.ServiceUnavailable, "captcha.unavailable", "We can't check you are a person right now. Try again later.");

        if (string.IsNullOrWhiteSpace(token))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "captcha.required", "Confirm that you are a person.");
        }

        if (token.Length > MaxTokenLength)
        {
            throw Failed();
        }

        var form = new List<KeyValuePair<string, string>> { new("secret", key), new("response", token) };
        if (clientAddress is not null)
        {
            form.Add(new("remoteip", clientAddress));
        }

        SiteVerifyAnswer? answer;
        try
        {
            using var content = new FormUrlEncodedContent(form);
            using var response = await http.PostAsync(SiteVerifyUrl, content, cancellationToken);
            answer = response.IsSuccessStatusCode ? await response.Content.ReadFromJsonAsync<SiteVerifyAnswer>(cancellationToken) : null;
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or System.Text.Json.JsonException && !cancellationToken.IsCancellationRequested)
        {
            // Cloudflare unreachable: fail closed rather than let a flood through.
            log.Warning(e, "Turnstile Siteverify was unreachable");
            throw new DomainRuleViolationException(ViolationKind.ServiceUnavailable, "captcha.unavailable", "We can't check you are a person right now. Try again later.");
        }

        if (answer is null)
        {
            log.Warning("Turnstile Siteverify answered with an error status");
            throw new DomainRuleViolationException(ViolationKind.ServiceUnavailable, "captcha.unavailable", "We can't check you are a person right now. Try again later.");
        }

        if (!answer.Success)
        {
            // Error codes only; never the token. `invalid-input-secret` means our key is wrong, which is ours to fix.
            if (answer.ErrorCodes?.Contains("invalid-input-secret") == true)
            {
                log.Error("Turnstile rejected the configured secret key");
            }

            throw Failed();
        }
    }

    private static DomainRuleViolationException Failed() =>
        new(ViolationKind.Validation, "captcha.failed", "The check failed. Try again.");

    private async Task<string?> SecretAsync(CancellationToken cancellationToken)
    {
        if (settings.Secret is { } inline)
        {
            return inline;
        }

        if (secret is not null || DateTimeOffset.UtcNow < nextTry || settings.SecretParameter is null)
        {
            return secret;
        }

        await gate.WaitAsync(cancellationToken);
        try
        {
            if (secret is null && DateTimeOffset.UtcNow >= nextTry)
            {
                using var ssm = new AmazonSimpleSystemsManagementClient();
                try
                {
                    var read = await ssm.GetParameterAsync(new GetParameterRequest { Name = settings.SecretParameter, WithDecryption = true }, cancellationToken);
                    secret = string.IsNullOrWhiteSpace(read.Parameter.Value) ? null : read.Parameter.Value.Trim();
                }
                catch (ParameterNotFoundException)
                {
                    secret = null;
                }

                nextTry = DateTimeOffset.UtcNow.AddMinutes(secret is null ? 2 : 60);
            }

            return secret;
        }
        finally
        {
            gate.Release();
        }
    }

    private sealed record SiteVerifyAnswer(
        [property: JsonPropertyName("success")] bool Success,
        [property: JsonPropertyName("error-codes")] string[]? ErrorCodes);
}

/// <summary>Endpoint filter: checks the Turnstile token of the request before the handler runs (`.RequireTurnstile()`).</summary>
public sealed class TurnstileFilter(ITurnstileVerifier verifier) : IEndpointFilter
{
    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        var http = context.HttpContext;
        await verifier.VerifyAsync(http.Request.Headers[TurnstileSettings.HeaderName].ToString(), ClientAddress.Of(http), http.RequestAborted);
        return await next(context);
    }
}

public static class TurnstileExtensions
{
    public static IServiceCollection AddTurnstile(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddSingleton(TurnstileSettings.From(configuration));
        // One verifier for the process, so the secret read from SSM is kept; its client renews connections every few minutes.
        services.AddSingleton<ITurnstileVerifier>(sp => new TurnstileVerifier(
            new HttpClient(new SocketsHttpHandler { PooledConnectionLifetime = TimeSpan.FromMinutes(5) }) { Timeout = TimeSpan.FromSeconds(5) },
            sp.GetRequiredService<TurnstileSettings>(),
            sp.GetRequiredService<Serilog.ILogger>()));
        return services;
    }

    /// <summary>The route needs a valid Turnstile token in `X-Turnstile-Token` (OPS-1).</summary>
    public static RouteHandlerBuilder RequireTurnstile(this RouteHandlerBuilder builder) =>
        builder.AddEndpointFilter<TurnstileFilter>();
}
