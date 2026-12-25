using System.Collections.Frozen;

namespace ProMarket.Api.Middleware;

/// <summary>
/// The marketplace's business events as properties of the one request log line (PERF-1, docs/19 section
/// "Observability"): `Event` is the flow and its outcome (`inquiry.create.ok`, `phone_sign_in.verify.rejected`,
/// `billing.webhook.server_error`), `Outcome` the outcome alone, `ProblemCode` the stable error code when there is one.
/// No new log lines, and nothing about a person: the endpoint's name, the status and a fixed code only, never a body,
/// a query string, a phone, an email or an account id. CloudWatch metric filters count these (observability-stack.ts).
/// </summary>
public static class MarketEvents
{
    /// <summary>The `HttpContext.Items` key Problems writes the problem's code to.</summary>
    public const string ProblemCodeItem = "promarket.problem.code";

    /// <summary>Endpoint name (`WithName`) to flow name. Endpoints not listed get an event only on a 5xx (`http.server_error`).</summary>
    public static readonly FrozenDictionary<string, string> Flows = new Dictionary<string, string>(StringComparer.Ordinal)
    {
        ["startPhoneSignIn"] = "phone_sign_in.start",
        ["verifyPhoneSignIn"] = "phone_sign_in.verify",
        ["refreshPhoneSession"] = "phone_sign_in.refresh",
        ["startPhoneLink"] = "phone_link.start",
        ["verifyPhoneLink"] = "phone_link.verify",
        ["createInquiry"] = "inquiry.create",
        ["sendMyInquiryMessage"] = "inquiry.customer_message",
        ["sendBusinessInquiryMessage"] = "inquiry.business_message",
        ["setBusinessInquiryStatus"] = "inquiry.status",
        ["closeMyInquiry"] = "inquiry.close",
        ["writeReview"] = "review.write",
        ["reportReview"] = "review.report",
        ["reportBusinessReview"] = "review.report",
        ["replyToReview"] = "review.reply",
        ["createReviewRequest"] = "review.request",
        ["platformModerateReview"] = "review.moderate",
        ["receiveBillingWebhook"] = "billing.webhook",
        ["getCheckout"] = "billing.checkout",
        ["changePlan"] = "billing.change_plan",
        ["cancelSubscription"] = "billing.cancel",
        ["resumeSubscription"] = "billing.resume",
        ["platformRunBillingJob"] = "billing.job",
        ["submitBusinessVerification"] = "verification.submit",
        ["platformDecideVerification"] = "verification.decide",
        ["reportClientError"] = "client.error",
    }.ToFrozenDictionary(StringComparer.Ordinal);

    /// <summary>ok (below 400), limited (429), rejected (other 4xx), server_error (5xx).</summary>
    public static string Outcome(int status) => status switch
    {
        >= 500 => "server_error",
        StatusCodes.Status429TooManyRequests => "limited",
        >= 400 => "rejected",
        _ => "ok"
    };

    /// <summary>The event for a finished request, or null when there is none to log.</summary>
    public static string? EventFor(string? endpointName, int status)
    {
        if (endpointName is not null && Flows.TryGetValue(endpointName, out var flow))
        {
            return $"{flow}.{Outcome(status)}";
        }

        return status >= 500 ? "http.server_error" : null;
    }

    /// <summary>Adds Event, Outcome and ProblemCode to the request line (Serilog's request logging options).</summary>
    public static void Enrich(Serilog.IDiagnosticContext diagnostic, HttpContext httpContext)
    {
        var name = httpContext.GetEndpoint()?.Metadata.GetMetadata<IEndpointNameMetadata>()?.EndpointName;
        var status = httpContext.Response.StatusCode;
        if (EventFor(name, status) is { } marketEvent)
        {
            diagnostic.Set("Event", marketEvent);
            diagnostic.Set("Outcome", Outcome(status));
        }

        if (httpContext.Items[ProblemCodeItem] is string code)
        {
            diagnostic.Set("ProblemCode", code);
        }
    }
}
