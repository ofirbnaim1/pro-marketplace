using System.Net.Http.Json;
using System.Text.Json.Serialization;
using Amazon.SimpleSystemsManagement;
using Amazon.SimpleSystemsManagement.Model;
using ProMarket.Platform.Modules.Identity.PhoneSignIn;

namespace ProMarket.Api.Identity.PhoneSignIn;

/// <summary>
/// Development and tests only (refused at startup in a deployed environment): writes the code to the API's log, so a
/// developer reads it in the terminal of `dotnet run`. <see cref="Last"/> keeps the latest code per phone for tests.
/// </summary>
public sealed class LocalCodeSender(Serilog.ILogger log) : IOneTimeCodeSender
{
    private readonly System.Collections.Concurrent.ConcurrentDictionary<string, string> last = new(StringComparer.Ordinal);

    public string Channel => "local";

    public bool IsAvailable => true;

    /// <summary>The last code sent to each phone (tests read it instead of the log).</summary>
    public IReadOnlyDictionary<string, string> Last => last;

    public Task SendAsync(OneTimeCodeMessage message, CancellationToken cancellationToken)
    {
        last[message.PhoneE164] = message.Code;
        // Deliberately the code itself: this sender exists so a developer can sign in without WhatsApp.
        log.Warning("LOCAL PHONE SIGN-IN CODE for {Phone:l}: {Code:l} (valid until {ExpiresAt:HH:mm:ss} UTC; local development only)",
            IsraeliMobile.National(message.PhoneE164), message.Code, message.ExpiresAt);
        return Task.CompletedTask;
    }
}

/// <summary>Where the WhatsApp Cloud API sender sends from; names and ids only, the token is in SSM.</summary>
public sealed record WhatsAppCloudSettings(
    string? PhoneNumberId,
    string? AccessTokenParameter,
    string TemplateName,
    string TemplateLanguage,
    string GraphVersion)
{
    /// <summary>
    /// `WHATSAPP_PHONE_NUMBER_ID` (the business number's id in Meta), `WHATSAPP_ACCESS_TOKEN_PARAMETER` (name of the
    /// SSM SecureString with a system-user token; a human writes it), `WHATSAPP_AUTH_TEMPLATE` (default
    /// `promarket_sign_in_code`, an approved Authentication template with a copy-code button),
    /// `WHATSAPP_AUTH_TEMPLATE_LANGUAGE` (default `he`), `WHATSAPP_GRAPH_VERSION` (default `v23.0`).
    /// </summary>
    public static WhatsAppCloudSettings From(IConfiguration configuration) => new(
        configuration["WHATSAPP_PHONE_NUMBER_ID"],
        configuration["WHATSAPP_ACCESS_TOKEN_PARAMETER"],
        configuration["WHATSAPP_AUTH_TEMPLATE"] is { Length: > 0 } name ? name : "promarket_sign_in_code",
        configuration["WHATSAPP_AUTH_TEMPLATE_LANGUAGE"] is { Length: > 0 } language ? language : "he",
        configuration["WHATSAPP_GRAPH_VERSION"] is { Length: > 0 } version ? version : "v23.0");
}

/// <summary>
/// Sends the code as a WhatsApp Cloud API Authentication template (docs/56 section 3.3). Every message is billed by
/// Meta (about $0.0053 per authentication message to an Israeli number, docs/56), so it runs only where
/// `PHONE_CODE_SENDER=whatsapp` is set, which needs the owner's approval of that cost (decision D-5).
/// </summary>
public sealed class WhatsAppCloudCodeSender(HttpClient http, WhatsAppCloudSettings settings, Serilog.ILogger log) : IOneTimeCodeSender, IDisposable
{
    private readonly SemaphoreSlim gate = new(1, 1);
    private string? token;
    private DateTimeOffset tokenReadAt = DateTimeOffset.MinValue;

    public string Channel => "whatsapp";

    public bool IsAvailable => settings.PhoneNumberId is { Length: > 0 } && settings.AccessTokenParameter is { Length: > 0 };

    public void Dispose() => gate.Dispose();

    /// <summary>The request body, apart so a test can pin its shape against Meta's documented format.</summary>
    public static object Body(WhatsAppCloudSettings settings, OneTimeCodeMessage message) => new
    {
        messaging_product = "whatsapp",
        recipient_type = "individual",
        to = message.PhoneE164.TrimStart('+'),
        type = "template",
        template = new
        {
            name = settings.TemplateName,
            language = new { code = settings.TemplateLanguage },
            components = new object[]
            {
                new { type = "body", parameters = new[] { new { type = "text", text = message.Code } } },
                // The copy-code button of an authentication template takes the code as its URL parameter.
                new { type = "button", sub_type = "url", index = "0", parameters = new[] { new { type = "text", text = message.Code } } }
            }
        }
    };

    public async Task SendAsync(OneTimeCodeMessage message, CancellationToken cancellationToken)
    {
        if (!IsAvailable)
        {
            throw new OneTimeCodeDeliveryException("WhatsApp is not configured.");
        }

        var accessToken = await TokenAsync(cancellationToken)
            ?? throw new OneTimeCodeDeliveryException("The WhatsApp token parameter is missing.");
        using var request = new HttpRequestMessage(HttpMethod.Post, $"https://graph.facebook.com/{settings.GraphVersion}/{settings.PhoneNumberId}/messages")
        {
            Content = JsonContent.Create(Body(settings, message))
        };
        request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", accessToken);

        HttpResponseMessage response;
        try
        {
            response = await http.SendAsync(request, cancellationToken);
        }
        catch (HttpRequestException e)
        {
            throw new OneTimeCodeDeliveryException("WhatsApp could not be reached.", e);
        }

        using (response)
        {
            if (!response.IsSuccessStatusCode)
            {
                // Meta's error code only; the body can echo the number.
                var error = await ReadErrorAsync(response, cancellationToken);
                log.Warning("WhatsApp refused a sign-in code: HTTP {Status}, error {ErrorCode}", (int)response.StatusCode, error?.Error?.Code);
                if ((int)response.StatusCode == 401)
                {
                    // An expired token: read it again on the next code.
                    tokenReadAt = DateTimeOffset.MinValue;
                }

                throw new OneTimeCodeDeliveryException($"WhatsApp answered {(int)response.StatusCode}.");
            }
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

    private static async Task<GraphErrorBody?> ReadErrorAsync(HttpResponseMessage response, CancellationToken cancellationToken)
    {
        try
        {
            return await response.Content.ReadFromJsonAsync<GraphErrorBody>(cancellationToken);
        }
        catch (System.Text.Json.JsonException)
        {
            return null;
        }
    }

    private sealed record GraphErrorBody([property: JsonPropertyName("error")] GraphError? Error);

    private sealed record GraphError([property: JsonPropertyName("code")] int? Code);
}
