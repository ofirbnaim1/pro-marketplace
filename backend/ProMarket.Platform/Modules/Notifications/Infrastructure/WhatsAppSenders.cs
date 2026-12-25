using System.Collections.Concurrent;
using System.Net.Http.Json;
using System.Text.Json.Serialization;
using Amazon.SimpleSystemsManagement;
using Amazon.SimpleSystemsManagement.Model;
using ProMarket.Platform.Modules.Identity.PhoneSignIn;
using ProMarket.Platform.Modules.Notifications.Domain;

namespace ProMarket.Platform.Modules.Notifications.Infrastructure;

/// <summary>One template to one number. <see cref="ButtonUrlSuffix"/> fills the URL button's `{{1}}`.</summary>
public sealed record WhatsAppTemplateMessage(string PhoneE164, string Template, string Language, IReadOnlyList<string> BodyParameters, string? ButtonUrlSuffix);

/// <summary>`Accepted`: Meta took it (billed only once delivered). `Retry`: try again later. `Failed`: never retry.</summary>
public enum WhatsAppSendOutcome
{
    Accepted,
    Retry,
    Failed
}

/// <summary><see cref="MessageId"/> is Meta's `wamid`, which the status webhook names; <see cref="ErrorCode"/> never echoes the number.</summary>
public sealed record WhatsAppSendResult(WhatsAppSendOutcome Outcome, string? MessageId, string? ErrorCode);

/// <summary>
/// Sends marketplace notification templates by WhatsApp (docs/56 section 2.1). Implementations: the WhatsApp Cloud API
/// (real, billable, off unless configured and approved: decision D-5) and the local logger (development and tests).
/// </summary>
public interface IWhatsAppSender
{
    /// <summary>`cloud` or `local`.</summary>
    string Name { get; }

    bool IsAvailable { get; }

    Task<WhatsAppSendResult> SendAsync(WhatsAppTemplateMessage message, CancellationToken cancellationToken);
}

/// <summary>
/// Which WhatsApp sender this process uses, from configuration (the API, for whether to offer the opt-in, and the
/// worker, which sends):
/// <list type="bullet">
///   <item>`WHATSAPP_NOTIFICATIONS=cloud`: <see cref="WhatsAppCloudSender"/> with M-6's settings
///   (`WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN_PARAMETER` naming the SSM SecureString, `WHATSAPP_GRAPH_VERSION`).
///   Billable: only with the owner's approval of the cost (D-5).</item>
///   <item>`WHATSAPP_NOTIFICATIONS=local`: <see cref="LocalWhatsAppSender"/>, refused in a deployed environment, as
///   phone sign-in's local code sender.</item>
///   <item>Otherwise off: no WhatsApp line is made, notices stay in the app and on push.</item>
/// </list>
/// </summary>
public static class WhatsAppChannelConfiguration
{
    public const string Setting = "WHATSAPP_NOTIFICATIONS";

    public static string Mode(Func<string, string?> setting) => setting(Setting)?.Trim().ToLowerInvariant() switch
    {
        "cloud" => "cloud",
        "local" => "local",
        _ => "off"
    };

    /// <summary>True when this environment can send at all (a sender is chosen and, for the cloud, configured).</summary>
    public static bool Enabled(Func<string, string?> setting) => Mode(setting) switch
    {
        "cloud" => WhatsAppCloudSettings.From(setting).IsConfigured,
        "local" => true,
        _ => false
    };

    /// <summary>On Lambda, or with an environment name other than `local` (dev, staging, prod).</summary>
    public static bool IsDeployed(Func<string, string?> setting) =>
        setting("AWS_LAMBDA_FUNCTION_NAME") is { Length: > 0 }
        || (setting("PROMARKET_ENVIRONMENT") is { Length: > 0 } name && !string.Equals(name, "local", StringComparison.OrdinalIgnoreCase));

    /// <summary>The sender, or null when the channel is off. Throws when the local sender is asked for in a deployed environment.</summary>
    public static IWhatsAppSender? Create(Func<string, string?> setting, HttpClient http, Action<string> log)
    {
        switch (Mode(setting))
        {
            case "cloud":
                return new WhatsAppCloudSender(http, WhatsAppCloudSettings.From(setting), log);
            case "local":
                if (IsDeployed(setting))
                {
                    throw new InvalidOperationException($"{Setting}=local writes messages to the log and is for local development only.");
                }

                return new LocalWhatsAppSender(log);
            default:
                return null;
        }
    }
}

/// <summary>Where the cloud sender sends from: ids and parameter names only, the token is in SSM (as M-6).</summary>
public sealed record WhatsAppCloudSettings(string? PhoneNumberId, string? AccessTokenParameter, string GraphVersion)
{
    public bool IsConfigured => PhoneNumberId is { Length: > 0 } && AccessTokenParameter is { Length: > 0 };

    public static WhatsAppCloudSettings From(Func<string, string?> setting) => new(
        setting("WHATSAPP_PHONE_NUMBER_ID"),
        setting("WHATSAPP_ACCESS_TOKEN_PARAMETER"),
        setting("WHATSAPP_GRAPH_VERSION") is { Length: > 0 } version ? version : "v23.0");
}

/// <summary>
/// The WhatsApp Cloud API (docs/56 section 2.1): `POST https://graph.facebook.com/&lt;version&gt;/&lt;phone number id&gt;/messages`
/// with an approved utility template. Meta bills each delivered message (about $0.0053 to an Israeli number, docs/56),
/// so it runs only where `WHATSAPP_NOTIFICATIONS=cloud` is set with the owner's approval (D-5). A 429, a 5xx or an
/// unreachable Graph API is retried; any other refusal is final. A timeout is final too: the message may have gone,
/// and a second copy would be billed and sent twice (the in-app notice and push still reach the person).
/// </summary>
public sealed class WhatsAppCloudSender(HttpClient http, WhatsAppCloudSettings settings, Action<string> log) : IWhatsAppSender, IDisposable
{
    private readonly SemaphoreSlim gate = new(1, 1);
    private string? token;
    private DateTimeOffset tokenReadAt = DateTimeOffset.MinValue;

    public string Name => "cloud";

    public bool IsAvailable => settings.IsConfigured;

    public void Dispose() => gate.Dispose();

    /// <summary>The request body, apart so a test can pin its shape against Meta's documented format.</summary>
    public static object Body(WhatsAppTemplateMessage message)
    {
        var components = new List<object>
        {
            new { type = "body", parameters = message.BodyParameters.Select(p => new { type = "text", text = p }).ToArray() }
        };
        if (message.ButtonUrlSuffix is { } suffix)
        {
            components.Add(new { type = "button", sub_type = "url", index = "0", parameters = new[] { new { type = "text", text = suffix } } });
        }

        return new
        {
            messaging_product = "whatsapp",
            recipient_type = "individual",
            to = message.PhoneE164.TrimStart('+'),
            type = "template",
            template = new { name = message.Template, language = new { code = message.Language }, components }
        };
    }

    public async Task<WhatsAppSendResult> SendAsync(WhatsAppTemplateMessage message, CancellationToken cancellationToken)
    {
        if (!IsAvailable)
        {
            return new WhatsAppSendResult(WhatsAppSendOutcome.Failed, null, "not_configured");
        }

        var accessToken = await TokenAsync(cancellationToken);
        if (accessToken is null)
        {
            return new WhatsAppSendResult(WhatsAppSendOutcome.Retry, null, "token_missing");
        }

        using var request = new HttpRequestMessage(HttpMethod.Post, $"https://graph.facebook.com/{settings.GraphVersion}/{settings.PhoneNumberId}/messages")
        {
            Content = JsonContent.Create(Body(message))
        };
        request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", accessToken);

        HttpResponseMessage response;
        try
        {
            response = await http.SendAsync(request, cancellationToken);
        }
        catch (HttpRequestException)
        {
            return new WhatsAppSendResult(WhatsAppSendOutcome.Retry, null, "unreachable");
        }
        catch (TaskCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            return new WhatsAppSendResult(WhatsAppSendOutcome.Failed, null, "timeout");
        }

        using (response)
        {
            if (response.IsSuccessStatusCode)
            {
                var sent = await ReadAsync<SendBody>(response, cancellationToken);
                return new WhatsAppSendResult(WhatsAppSendOutcome.Accepted, sent?.Messages is { Count: > 0 } list ? list[0].Id : null, null);
            }

            // Meta's error code only; the body can echo the number.
            var error = (await ReadAsync<GraphErrorBody>(response, cancellationToken))?.Error?.Code;
            var status = (int)response.StatusCode;
            log($"WhatsApp refused a notification template: HTTP {status}, error {error}");
            if (status == 401)
            {
                // An expired token: read it again next time.
                tokenReadAt = DateTimeOffset.MinValue;
            }

            var code = error is { } c ? $"wa_{c}" : $"http_{status}";
            // 130429 / 131056: Meta's throughput and pair rate limits; worth another try later.
            var retry = status is 401 or 429 || status >= 500 || error is 130429 or 131056;
            return new WhatsAppSendResult(retry ? WhatsAppSendOutcome.Retry : WhatsAppSendOutcome.Failed, null, code);
        }
    }

    private async Task<string?> TokenAsync(CancellationToken cancellationToken)
    {
        if (token is not null && DateTimeOffset.UtcNow - tokenReadAt < TimeSpan.FromMinutes(10))
        {
            return token;
        }

        await gate.WaitAsync(cancellationToken);
        try
        {
            using var ssm = new AmazonSimpleSystemsManagementClient();
            var parameter = await ssm.GetParameterAsync(new GetParameterRequest { Name = settings.AccessTokenParameter, WithDecryption = true }, cancellationToken);
            token = parameter.Parameter.Value;
            tokenReadAt = DateTimeOffset.UtcNow;
            return token;
        }
        catch (ParameterNotFoundException)
        {
            return null;
        }
        finally
        {
            gate.Release();
        }
    }

    private static async Task<T?> ReadAsync<T>(HttpResponseMessage response, CancellationToken cancellationToken)
        where T : class
    {
        try
        {
            return await response.Content.ReadFromJsonAsync<T>(cancellationToken);
        }
        catch (System.Text.Json.JsonException)
        {
            return null;
        }
    }

    private sealed record SendBody([property: JsonPropertyName("messages")] IReadOnlyList<SentMessage>? Messages);

    private sealed record SentMessage([property: JsonPropertyName("id")] string? Id);

    private sealed record GraphErrorBody([property: JsonPropertyName("error")] GraphError? Error);

    private sealed record GraphError([property: JsonPropertyName("code")] int? Code);
}

/// <summary>
/// Development and tests only (refused at startup in a deployed environment, like phone sign-in's `LocalCodeSender`):
/// writes the message to the log with the number masked, and keeps it in <see cref="Sent"/> for tests.
/// </summary>
public sealed class LocalWhatsAppSender(Action<string> log) : IWhatsAppSender
{
    private readonly ConcurrentQueue<WhatsAppTemplateMessage> sent = new();

    public string Name => "local";

    public bool IsAvailable => true;

    public IReadOnlyCollection<WhatsAppTemplateMessage> Sent => sent;

    public Task<WhatsAppSendResult> SendAsync(WhatsAppTemplateMessage message, CancellationToken cancellationToken)
    {
        sent.Enqueue(message);
        var words = WhatsAppTemplates.All.FirstOrDefault(t => t.Name == message.Template) is { } template
            ? WhatsAppTemplates.Render(template, message.BodyParameters)
            : message.Template;
        log($"LOCAL WHATSAPP to {IsraeliMobile.Mask(message.PhoneE164)} ({message.Template}): {words} [{message.ButtonUrlSuffix}] (local development only)");
        return Task.FromResult(new WhatsAppSendResult(WhatsAppSendOutcome.Accepted, $"wamid.local.{Guid.NewGuid():N}", null));
    }
}
