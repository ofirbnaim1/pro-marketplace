using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Amazon.SimpleSystemsManagement;
using Amazon.SimpleSystemsManagement.Model;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Notifications.Domain;

namespace ProMarket.Platform.Modules.Notifications.Application;

/// <summary>What one signed webhook call changed: message statuses applied, failures handed to push, consents withdrawn.</summary>
public sealed record WhatsAppWebhookOutcome(int Statuses, int Failed, int OptOuts);

/// <summary>
/// The two secrets of Meta's webhook (docs/56 section 2.1), never in the repository:
/// <list type="bullet">
///   <item>The app secret, which signs every call (`X-Hub-Signature-256: sha256=&lt;HMAC-SHA256 of the raw body&gt;`): the
///   SSM SecureString named by `WHATSAPP_APP_SECRET_PARAMETER` (`/promarket/&lt;env&gt;/whatsapp/app-secret`).</item>
///   <item>The verify token Meta echoes once when the webhook is registered: `WHATSAPP_WEBHOOK_VERIFY_TOKEN_PARAMETER`
///   (`/promarket/&lt;env&gt;/whatsapp/webhook-verify-token`).</item>
/// </list>
/// Local runs and tests only (<paramref name="development"/>): `WHATSAPP_APP_SECRET` and `WHATSAPP_WEBHOOK_VERIFY_TOKEN`
/// inline. Without a secret the webhook answers 404 and changes nothing. Read once, kept in memory for ten minutes.
/// </summary>
public sealed class WhatsAppWebhookSecrets(Func<string, string?> setting, bool development) : IDisposable
{
    private readonly SemaphoreSlim gate = new(1, 1);
    private readonly Dictionary<string, (string? Value, DateTimeOffset ReadAt)> cache = new(StringComparer.Ordinal);

    public void Dispose() => gate.Dispose();

    public Task<string?> AppSecretAsync(CancellationToken cancellationToken) => ReadAsync("WHATSAPP_APP_SECRET", cancellationToken);

    public Task<string?> VerifyTokenAsync(CancellationToken cancellationToken) => ReadAsync("WHATSAPP_WEBHOOK_VERIFY_TOKEN", cancellationToken);

    private async Task<string?> ReadAsync(string name, CancellationToken cancellationToken)
    {
        await gate.WaitAsync(cancellationToken);
        try
        {
            if (cache.TryGetValue(name, out var hit) && DateTimeOffset.UtcNow - hit.ReadAt < TimeSpan.FromMinutes(10))
            {
                return hit.Value;
            }

            string? value = null;
            if (setting(name + "_PARAMETER") is { Length: > 0 } parameter)
            {
                using var ssm = new AmazonSimpleSystemsManagementClient();
                try
                {
                    value = (await ssm.GetParameterAsync(new GetParameterRequest { Name = parameter, WithDecryption = true }, cancellationToken)).Parameter.Value;
                }
                catch (ParameterNotFoundException)
                {
                    value = null;
                }
            }
            else if (development && setting(name) is { Length: > 0 } inline)
            {
                value = inline;
            }

            value = value is { Length: >= 8 } ? value.Trim() : null;
            cache[name] = (value, DateTimeOffset.UtcNow);
            return value;
        }
        finally
        {
            gate.Release();
        }
    }
}

/// <summary>
/// Meta's WhatsApp webhook (docs/56 section 2.1), anonymous at the gateway and checked here by its signature:
/// <list type="bullet">
///   <item>Registration (GET): Meta sends `hub.mode=subscribe`, `hub.verify_token` and `hub.challenge`; the challenge
///   goes back when the token matches.</item>
///   <item>Statuses (POST): `sent`, `delivered`, `read` and `failed` for each message we sent, by its `wamid`. A
///   status never goes back (a late `sent` after `read` changes nothing; a repeated event is a no-op). A `failed`
///   message marks its line `failed` and, if push was skipped because WhatsApp had taken the notice, frees the
///   push line, so the next delivery run sends push instead (the fallback).</item>
///   <item>Messages (POST): a whole answer "STOP" or "הסר" withdraws the WhatsApp consent of the account with that
///   number (source `whatsapp_reply`). Every other message is ignored and not stored.</item>
/// </list>
/// The body is never stored or logged: it carries phone numbers.
/// </summary>
public interface IWhatsAppWebhooks
{
    /// <summary>The challenge to answer, or null (403). 404 `whatsapp.webhook_disabled` without a verify token.</summary>
    Task<string?> VerifySubscriptionAsync(string? mode, string? token, string? challenge, CancellationToken cancellationToken);

    /// <summary>401 `whatsapp.signature_invalid` for an unsigned or wrongly signed body; 404 without an app secret.</summary>
    Task<WhatsAppWebhookOutcome> ReceiveAsync(string? signature, byte[] body, CancellationToken cancellationToken);
}

public sealed class WhatsAppWebhooks(IDataSourceProvider dataSources, WhatsAppWebhookSecrets secrets, TimeProvider? clock = null) : IWhatsAppWebhooks
{
    private static readonly Dictionary<string, int> Rank = new(StringComparer.Ordinal)
    {
        ["sending"] = 0,
        ["sent"] = 1,
        ["delivered"] = 2,
        ["read"] = 3
    };

    public async Task<string?> VerifySubscriptionAsync(string? mode, string? token, string? challenge, CancellationToken cancellationToken)
    {
        var expected = await secrets.VerifyTokenAsync(cancellationToken)
            ?? throw new DomainRuleViolationException(ViolationKind.NotFound, "whatsapp.webhook_disabled", "WhatsApp is not connected in this environment.");
        if (mode != "subscribe" || token is null || challenge is not { Length: > 0 and <= 200 })
        {
            return null;
        }

        return CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(token), Encoding.UTF8.GetBytes(expected)) ? challenge : null;
    }

    /// <summary>`sha256=` and the hex HMAC-SHA256 of the raw body under the app secret, compared in constant time.</summary>
    public static bool SignatureValid(string? header, byte[] body, string appSecret)
    {
        if (header is null || !header.StartsWith("sha256=", StringComparison.Ordinal))
        {
            return false;
        }

        byte[] given;
        try
        {
            given = Convert.FromHexString(header.AsSpan(7));
        }
        catch (FormatException)
        {
            return false;
        }

        var expected = HMACSHA256.HashData(Encoding.UTF8.GetBytes(appSecret), body);
        return given.Length == expected.Length && CryptographicOperations.FixedTimeEquals(given, expected);
    }

    public async Task<WhatsAppWebhookOutcome> ReceiveAsync(string? signature, byte[] body, CancellationToken cancellationToken)
    {
        var secret = await secrets.AppSecretAsync(cancellationToken)
            ?? throw new DomainRuleViolationException(ViolationKind.NotFound, "whatsapp.webhook_disabled", "WhatsApp is not connected in this environment.");
        if (!SignatureValid(signature, body, secret))
        {
            throw new DomainRuleViolationException(ViolationKind.Unauthorized, "whatsapp.signature_invalid", "The event is not signed by Meta.");
        }

        var (statuses, stops) = Parse(body);
        var now = (clock ?? TimeProvider.System).GetUtcNow();
        int applied = 0, failed = 0, optOuts = 0;
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken);
        foreach (var (wamid, status, error) in statuses)
        {
            var (changed, isFailure) = await ApplyStatusAsync(unitOfWork, wamid, status, error, now, cancellationToken);
            applied += changed ? 1 : 0;
            failed += isFailure ? 1 : 0;
        }

        foreach (var phone in stops)
        {
            await using var withdraw = unitOfWork.Command(
                """
                UPDATE notifications.whatsapp_consents SET state = 'withdrawn', source = 'whatsapp_reply', withdrawn_at = $2, updated_at = $2
                WHERE phone_e164 = $1 AND state = 'granted'
                RETURNING user_account_id
                """,
                phone, now);
            var accounts = new List<Guid>();
            await using (var reader = await withdraw.ExecuteReaderAsync(cancellationToken))
            {
                while (await reader.ReadAsync(cancellationToken))
                {
                    accounts.Add(reader.GetGuid(0));
                }
            }

            foreach (var account in accounts)
            {
                await WhatsAppConsents.EventAsync(unitOfWork, account, phone, "withdrawn", "whatsapp_reply", now, cancellationToken);
                optOuts++;
            }
        }

        if (failed > 0 && NotificationSignal.Send is { } send)
        {
            unitOfWork.AfterCommit(nameof(NotificationSignal), send);
        }

        await unitOfWork.CommitAsync(cancellationToken);
        return new WhatsAppWebhookOutcome(applied, failed, optOuts);
    }

    private static async Task<(bool Changed, bool Failure)> ApplyStatusAsync(UnitOfWork unitOfWork, string wamid, string status, string? error, DateTimeOffset now, CancellationToken cancellationToken)
    {
        Guid organization, delivery;
        string current;
        await using (var find = unitOfWork.Command(
            "SELECT organization_id, delivery_id, status FROM notifications.whatsapp_messages WHERE wamid = $1 FOR UPDATE", wamid))
        await using (var reader = await find.ExecuteReaderAsync(cancellationToken))
        {
            if (!await reader.ReadAsync(cancellationToken))
            {
                return (false, false);
            }

            organization = reader.GetGuid(0);
            delivery = reader.GetGuid(1);
            current = reader.GetString(2);
        }

        if (status == "failed")
        {
            // A message already delivered or read stays so; a failed one stays failed.
            if (current is not ("sending" or "sent"))
            {
                return (false, false);
            }

            var code = error is null ? "wa_failed" : $"wa_{error}";
            await ExecuteAsync(unitOfWork, "UPDATE notifications.whatsapp_messages SET status = 'failed', error_code = $3, status_at = $4 WHERE organization_id = $1 AND delivery_id = $2",
                cancellationToken, organization, delivery, code[..Math.Min(code.Length, 60)], now);
            await ExecuteAsync(unitOfWork,
                """
                UPDATE notifications.deliveries SET status = 'failed', last_error_code = $3, updated_at = $4
                WHERE organization_id = $1 AND id = $2 AND channel = 'whatsapp' AND status IN ('accepted', 'delivered')
                """,
                cancellationToken, organization, delivery, code[..Math.Min(code.Length, 60)], now);
            // The fallback: push skipped because of this message goes out on the next run.
            await ExecuteAsync(unitOfWork,
                """
                DELETE FROM notifications.deliveries p
                USING notifications.deliveries w
                WHERE w.organization_id = $1 AND w.id = $2
                  AND p.organization_id = w.organization_id AND p.request_id = w.request_id
                  AND p.channel = 'push' AND p.status = 'skipped' AND p.skip_reason = 'other_channel'
                """,
                cancellationToken, organization, delivery);
            return (true, true);
        }

        if (!Rank.TryGetValue(status, out var next) || !Rank.TryGetValue(current, out var was) || next <= was)
        {
            return (false, false);
        }

        await ExecuteAsync(unitOfWork, "UPDATE notifications.whatsapp_messages SET status = $3, status_at = $4 WHERE organization_id = $1 AND delivery_id = $2",
            cancellationToken, organization, delivery, status, now);
        if (status is "delivered" or "read")
        {
            await ExecuteAsync(unitOfWork,
                "UPDATE notifications.deliveries SET status = 'delivered', updated_at = $3 WHERE organization_id = $1 AND id = $2 AND status = 'accepted'",
                cancellationToken, organization, delivery, now);
        }

        return (true, false);
    }

    /// <summary>
    /// The statuses (wamid, status, first error code) and the numbers that answered STOP, from Meta's
    /// `entry[].changes[].value` shape. Anything else in the body is ignored; malformed JSON is 400.
    /// </summary>
    public static (List<(string Wamid, string Status, string? Error)> Statuses, List<string> Stops) Parse(byte[] body)
    {
        var statuses = new List<(string, string, string?)>();
        var stops = new List<string>();
        JsonDocument document;
        try
        {
            document = JsonDocument.Parse(body);
        }
        catch (JsonException)
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "whatsapp.webhook_invalid", "The event is not JSON.");
        }

        using (document)
        {
            foreach (var value in Values(document.RootElement))
            {
                if (value.TryGetProperty("statuses", out var list) && list.ValueKind == JsonValueKind.Array)
                {
                    foreach (var item in list.EnumerateArray())
                    {
                        if (Text(item, "id") is { Length: > 0 and <= 200 } id && Text(item, "status") is { } status)
                        {
                            string? error = null;
                            if (item.TryGetProperty("errors", out var errors) && errors.ValueKind == JsonValueKind.Array && errors.GetArrayLength() > 0
                                && errors[0].TryGetProperty("code", out var code) && code.ValueKind == JsonValueKind.Number)
                            {
                                error = code.GetRawText();
                            }

                            statuses.Add((id, status, error));
                        }
                    }
                }

                if (value.TryGetProperty("messages", out var messages) && messages.ValueKind == JsonValueKind.Array)
                {
                    foreach (var message in messages.EnumerateArray())
                    {
                        string? text = null;
                        if (message.TryGetProperty("text", out var t))
                        {
                            text = Text(t, "body");
                        }
                        else if (message.TryGetProperty("button", out var b))
                        {
                            text = Text(b, "text");
                        }

                        if (Text(message, "from") is { Length: >= 8 and <= 15 } from && from.All(char.IsAsciiDigit) && WhatsAppConsentText.IsStop(text))
                        {
                            stops.Add("+" + from);
                        }
                    }
                }
            }
        }

        return (statuses, stops);
    }

    private static IEnumerable<JsonElement> Values(JsonElement root)
    {
        if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("entry", out var entries) || entries.ValueKind != JsonValueKind.Array)
        {
            yield break;
        }

        foreach (var entry in entries.EnumerateArray())
        {
            if (entry.ValueKind != JsonValueKind.Object || !entry.TryGetProperty("changes", out var changes) || changes.ValueKind != JsonValueKind.Array)
            {
                continue;
            }

            foreach (var change in changes.EnumerateArray())
            {
                if (change.ValueKind == JsonValueKind.Object && change.TryGetProperty("value", out var value) && value.ValueKind == JsonValueKind.Object)
                {
                    yield return value;
                }
            }
        }
    }

    private static string? Text(JsonElement element, string name) =>
        element.ValueKind == JsonValueKind.Object && element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    private static async Task ExecuteAsync(UnitOfWork unitOfWork, string sql, CancellationToken cancellationToken, params object?[] parameters)
    {
        await using var command = unitOfWork.Command(sql, parameters);
        await command.ExecuteNonQueryAsync(cancellationToken);
    }
}
