using ProMarket.Api.Tenancy;
using ProMarket.Contracts.Api.Notifications;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Notifications.Application;

namespace ProMarket.Api.Endpoints;

/// <summary>
/// The WhatsApp channel (docs/56 section 2.1, task M-7): the account's opt-in, for customers and professionals alike,
/// and Meta's webhook (registration and delivery statuses), anonymous and checked by its signature.
/// </summary>
public static class WhatsAppEndpoints
{
    private const int MaxWebhookBytes = 256 * 1024;

    public static IEndpointRouteBuilder MapWhatsAppEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var account = endpoints.MapAccountGroup();
        account.MapGet("/me/whatsapp-consent", GetAsync).WithName("getMyWhatsAppConsent").Produces<WhatsAppConsentResponse>();
        account.MapPut("/me/whatsapp-consent", UpdateAsync).WithName("updateMyWhatsAppConsent").Produces<WhatsAppConsentResponse>();

        // Meta's webhook: no token, the app secret's signature instead (SEC-3's model for provider webhooks).
        endpoints.MapGet("/api/v1/webhooks/whatsapp", VerifyAsync).AllowAnonymous().WithName("verifyWhatsAppWebhook").Produces<string>(contentType: "text/plain");
        endpoints.MapPost("/api/v1/webhooks/whatsapp", ReceiveAsync).AllowAnonymous().WithName("receiveWhatsAppWebhook").Produces<WhatsAppWebhookAckResponse>();
        return endpoints;
    }

    private static async Task<IResult> GetAsync(HttpContext httpContext, IAccountDirectory accounts, IWhatsAppConsentService service)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        return caller is null ? problem! : Results.Ok(ToResponse(await service.GetAsync(caller, httpContext.RequestAborted)));
    }

    private static async Task<IResult> UpdateAsync(HttpContext httpContext, WhatsAppConsentInput request, IAccountDirectory accounts, IWhatsAppConsentService service)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        if (caller is null)
        {
            return problem!;
        }

        var granted = request.Granted ?? throw new DomainRuleViolationException(ViolationKind.Validation, "granted.required", "This field is required.", "granted");
        return Results.Ok(ToResponse(await service.SetAsync(caller, granted, request.Source, httpContext.RequestAborted)));
    }

    private static async Task<IResult> VerifyAsync(HttpContext httpContext, IWhatsAppWebhooks webhooks)
    {
        var query = httpContext.Request.Query;
        var challenge = await webhooks.VerifySubscriptionAsync(query["hub.mode"], query["hub.verify_token"], query["hub.challenge"], httpContext.RequestAborted);
        return challenge is null ? Results.StatusCode(StatusCodes.Status403Forbidden) : Results.Text(challenge, "text/plain");
    }

    private static async Task<IResult> ReceiveAsync(HttpContext httpContext, IWhatsAppWebhooks webhooks)
    {
        if (httpContext.Request.ContentLength is > MaxWebhookBytes)
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "whatsapp.webhook_invalid", "The event is too large.");
        }

        // The raw bytes: the signature covers exactly what Meta sent.
        using var buffer = new MemoryStream();
        await httpContext.Request.Body.CopyToAsync(buffer, httpContext.RequestAborted);
        if (buffer.Length > MaxWebhookBytes)
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "whatsapp.webhook_invalid", "The event is too large.");
        }

        await webhooks.ReceiveAsync(httpContext.Request.Headers["X-Hub-Signature-256"].FirstOrDefault(), buffer.ToArray(), httpContext.RequestAborted);
        return Results.Ok(new WhatsAppWebhookAckResponse("received"));
    }

    private static WhatsAppConsentResponse ToResponse(WhatsAppConsentView view) =>
        new(view.Available, view.Granted, view.PhoneVerified, view.PhoneMasked, view.GrantedAt, view.TextVersion);
}
