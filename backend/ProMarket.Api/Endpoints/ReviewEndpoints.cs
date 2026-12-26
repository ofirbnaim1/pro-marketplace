using ProMarket.Api.Abuse;
using ProMarket.Api.Middleware;
using ProMarket.Api.Tenancy;
using ProMarket.Contracts.Api.Marketplace;
using ProMarket.Contracts.Api.Platform;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.RateLimits;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Marketplace.Application;
using ProMarket.Platform.Modules.Marketplace.Domain;

namespace ProMarket.Api.Endpoints;

/// <summary>
/// Reviews and trust (docs/55, task M-8): the published reviews and the review link for anyone, writing and reporting
/// a review for a signed-in customer, the business's reviews, replies, reports, review requests and verification for
/// its owner, and the operator's verification and moderation queues. The services hold the rules; these handlers
/// translate HTTP.
/// </summary>
public static class ReviewEndpoints
{
    /// <summary>Reviews change when one is written or moderated: a minute in any cache.</summary>
    private const string ReviewCaching = "public, max-age=60";

    /// <summary>Reviews and reports one account may send an hour, counted before the rules so refused tries count too.</summary>
    private const int WritesPerUserPerHour = 10;

    /// <summary>
    /// Tries one review link may take an hour, from any account (SEC-1 F-3): a forwarded link can't be used to guess the
    /// phone it was sent to by spreading the tries over many accounts.
    /// </summary>
    private const int WritesPerLinkPerHour = 10;

    /// <summary>Review writes one address may send an hour, whatever the account (SEC-1 F-3).</summary>
    private const int WritesPerAddressPerHour = 30;

    public static IEndpointRouteBuilder MapReviewEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var anyone = endpoints.MapPublicMarketplaceGroup();
        anyone.MapGet("/businesses/{slug}/reviews", PublicReviewsAsync).AllowAnonymous().WithName("listPublicBusinessReviews").Produces<PublicReviewPageResponse>();
        anyone.MapPost("/review-links/preview", PreviewAsync).AllowAnonymous().WithName("previewReviewLink").Produces<ReviewLinkPreviewResponse>();

        var account = endpoints.MapAccountGroup();
        account.MapPost("/reviews", WriteAsync).RequireTurnstile().WithName("writeReview").Produces<WrittenReviewResponse>(StatusCodes.Status201Created);
        account.MapPost("/businesses/{slug}/reviews/{reviewId:guid}/reports", ReportAsCustomerAsync).WithName("reportReview").Produces(StatusCodes.Status204NoContent);

        var tenant = endpoints.MapTenantGroup();
        tenant.MapGet("/business/reviews", BusinessReviewsAsync).RequirePermission(Permissions.MarketplaceReviewsReply).WithName("listBusinessReviews").Produces<BusinessReviewPageResponse>();
        tenant.MapPost("/business/reviews/{reviewId:guid}/reply", ReplyAsync).RequirePermission(Permissions.MarketplaceReviewsReply).WithName("replyToReview").Produces<BusinessReviewResponse>();
        tenant.MapPost("/business/reviews/{reviewId:guid}/reports", ReportAsBusinessAsync).RequirePermission(Permissions.MarketplaceReviewsReply).WithName("reportBusinessReview").Produces<BusinessReviewResponse>();
        tenant.MapGet("/business/review-requests", RequestsAsync).RequirePermission(Permissions.MarketplaceReviewsReply).WithName("listReviewRequests").Produces<ReviewRequestPageResponse>();
        tenant.MapPost("/business/review-requests", CreateRequestAsync).RequirePermission(Permissions.MarketplaceReviewsReply).WithName("createReviewRequest").Produces<CreatedReviewRequestResponse>(StatusCodes.Status201Created);
        tenant.MapGet("/business/verification", VerificationAsync).RequirePermission(Permissions.MarketplacePageEdit).WithName("getBusinessVerification").Produces<BusinessVerificationResponse>();
        tenant.MapPost("/business/verification", SubmitVerificationAsync).RequirePermission(Permissions.MarketplacePageEdit).WithName("submitBusinessVerification").Produces<BusinessVerificationResponse>();

        var platform = endpoints.MapPlatformGroup();
        platform.MapGet("/marketplace/verifications", VerificationQueueAsync).WithName("platformListVerifications").Produces<VerificationQueueResponse>();
        platform.MapGet("/marketplace/verifications/{organizationId:guid}", VerificationCaseAsync).WithName("platformGetVerification").Produces<VerificationCaseResponse>();
        platform.MapPost("/marketplace/verifications/{organizationId:guid}/decision", DecideVerificationAsync).WithName("platformDecideVerification").Produces<VerificationQueueItemResponse>();
        platform.MapGet("/marketplace/review-reports", ModerationQueueAsync).WithName("platformListReportedReviews").Produces<ModerationQueueResponse>();
        platform.MapPost("/marketplace/reviews/{reviewId:guid}/decision", ModerateAsync).WithName("platformModerateReview").Produces<ModerationItemResponse>();

        return endpoints;
    }

    private static async Task<IResult> PublicReviewsAsync(HttpContext httpContext, string slug, Guid? before, int? limit, IReviewService reviews)
    {
        var page = await reviews.ListPublicAsync(slug, before, limit ?? 10, httpContext.RequestAborted)
            ?? throw new DomainRuleViolationException(ViolationKind.NotFound, "business.not_found", "There is no such business page.");
        httpContext.Response.Headers.CacheControl = ReviewCaching;
        return Results.Ok(new PublicReviewPageResponse(
            ToResponse(page.Rating),
            [.. page.Items.Select(r => new PublicReviewResponse(r.Id, r.ReviewerName, r.Invited, ToResponse(r.Scores), r.Text, r.CreatedAt, Reply(r.Reply, r.RepliedAt)))],
            page.NextBefore));
    }

    private static async Task<IResult> PreviewAsync(HttpContext httpContext, ReviewLinkRequest request, IReviewService reviews)
    {
        var preview = await reviews.PreviewAsync(request.Token, httpContext.RequestAborted);
        return Results.Ok(new ReviewLinkPreviewResponse(preview.BusinessSlug, preview.BusinessName, preview.NeedsPhone, preview.ExpiresAt, preview.NeedsVerifiedPhone));
    }

    private static async Task<IResult> WriteAsync(
        HttpContext httpContext,
        WriteReviewRequest request,
        IAccountDirectory accounts,
        IReviewService reviews,
        IClientRateLimiter limiter)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        if (caller is null)
        {
            return problem!;
        }

        await limiter.HitAsync("review.write.user", caller.UserAccountId.ToString(), WritesPerUserPerHour, httpContext.RequestAborted);
        if (ClientAddress.Of(httpContext) is { } address)
        {
            await limiter.HitAsync("review.write.ip", address, WritesPerAddressPerHour, httpContext.RequestAborted);
        }

        if (request.Token is { Length: > 0 } token)
        {
            // The limiter keeps a hash of the token, never the token.
            await limiter.HitAsync("review.write.link", token, WritesPerLinkPerHour, httpContext.RequestAborted);
        }

        var written = await reviews.WriteAsync(
            caller,
            CorrelationId(httpContext),
            new ReviewSubmission(request.Token, request.Phone, request.ScoreQuality, request.ScorePrice, request.ScoreTime, request.ScoreAttitude, request.Text),
            httpContext.RequestAborted);
        return Results.Json(new WrittenReviewResponse(written.ReviewId, written.BusinessSlug, written.BusinessName), statusCode: StatusCodes.Status201Created);
    }

    private static async Task<IResult> ReportAsCustomerAsync(
        HttpContext httpContext,
        string slug,
        Guid reviewId,
        ReportReviewRequest request,
        IAccountDirectory accounts,
        IReviewService reviews,
        IClientRateLimiter limiter)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        if (caller is null)
        {
            return problem!;
        }

        await limiter.HitAsync("review.write.user", caller.UserAccountId.ToString(), WritesPerUserPerHour, httpContext.RequestAborted);
        await reviews.ReportAsCustomerAsync(caller, CorrelationId(httpContext), slug, reviewId, request.Reason, request.Note, httpContext.RequestAborted);
        return Results.NoContent();
    }

    private static async Task<IResult> BusinessReviewsAsync(HttpContext httpContext, Guid? before, int? limit, IReviewService reviews)
    {
        var page = await reviews.ListForBusinessAsync(TenantRouteFilter.Current(httpContext), before, limit ?? 20, httpContext.RequestAborted);
        return Results.Ok(new BusinessReviewPageResponse(ToResponse(page.Rating), [.. page.Items.Select(ToResponse)], page.NextBefore));
    }

    private static async Task<IResult> ReplyAsync(HttpContext httpContext, Guid reviewId, ReplyToReviewRequest request, IReviewService reviews) =>
        Results.Ok(ToResponse(await reviews.ReplyAsync(TenantRouteFilter.Current(httpContext), reviewId, request.Text, httpContext.RequestAborted)));

    private static async Task<IResult> ReportAsBusinessAsync(HttpContext httpContext, Guid reviewId, ReportReviewRequest request, IReviewService reviews) =>
        Results.Ok(ToResponse(await reviews.ReportAsBusinessAsync(TenantRouteFilter.Current(httpContext), reviewId, request.Reason, request.Note, httpContext.RequestAborted)));

    private static async Task<IResult> RequestsAsync(HttpContext httpContext, Guid? before, int? limit, IReviewService reviews)
    {
        var page = await reviews.ListRequestsAsync(TenantRouteFilter.Current(httpContext), before, limit ?? 50, httpContext.RequestAborted);
        return Results.Ok(new ReviewRequestPageResponse([.. page.Items.Select(ToResponse)], page.NextBefore, page.SentInWindow, page.WindowLimit));
    }

    /// <summary>
    /// The link is `&lt;client app&gt;/r#&lt;token&gt;`: the token sits in the fragment, which browsers never send, so it
    /// stays out of every access log (as invitations, docs/26 section 5.3). It is shown once; the console shares it by
    /// WhatsApp, SMS or copy from the professional's own phone until the WhatsApp channel (M-7) sends it.
    /// </summary>
    private static async Task<IResult> CreateRequestAsync(HttpContext httpContext, CreateReviewRequestRequest request, IReviewService reviews, AppLinks links)
    {
        var created = await reviews.CreateRequestAsync(TenantRouteFilter.Current(httpContext), request.Phone, request.CustomerName, httpContext.RequestAborted);
        return Results.Json(
            new CreatedReviewRequestResponse(ToResponse(created.Request), new Uri($"{links.ClientApp}/r#{created.Token}")),
            statusCode: StatusCodes.Status201Created);
    }

    private static async Task<IResult> VerificationAsync(HttpContext httpContext, IVerificationService verification) =>
        Results.Ok(ToResponse(await verification.GetAsync(TenantRouteFilter.Current(httpContext), httpContext.RequestAborted)));

    private static async Task<IResult> SubmitVerificationAsync(HttpContext httpContext, SubmitVerificationRequest request, IVerificationService verification) =>
        Results.Ok(ToResponse(await verification.SubmitAsync(TenantRouteFilter.Current(httpContext), request.RegistrationNumber, request.LicenceNumber, httpContext.RequestAborted)));

    private static async Task<IResult> VerificationQueueAsync(HttpContext httpContext, string? status, IVerificationService verification) =>
        Results.Ok(new VerificationQueueResponse([.. (await verification.QueueAsync(status, httpContext.RequestAborted)).Select(ToResponse)]));

    private static async Task<IResult> VerificationCaseAsync(HttpContext httpContext, Guid organizationId, IVerificationService verification)
    {
        var found = await verification.OpenAsync(OperatorRouteFilter.Current(httpContext), organizationId, httpContext.RequestAborted);
        httpContext.Response.Headers.CacheControl = "no-store";
        return Results.Ok(new VerificationCaseResponse(ToResponse(found.Business), found.RegistrationNumber, found.LicenceNumber, found.Note));
    }

    private static async Task<IResult> DecideVerificationAsync(HttpContext httpContext, Guid organizationId, VerificationDecisionRequest request, IVerificationService verification) =>
        Results.Ok(ToResponse(await verification.DecideAsync(OperatorRouteFilter.Current(httpContext), organizationId, request.Decision, request.Reason, httpContext.RequestAborted)));

    private static async Task<IResult> ModerationQueueAsync(HttpContext httpContext, IReviewModerationService moderation) =>
        Results.Ok(new ModerationQueueResponse([.. (await moderation.QueueAsync(httpContext.RequestAborted)).Select(ToResponse)]));

    private static async Task<IResult> ModerateAsync(HttpContext httpContext, Guid reviewId, ModerationDecisionRequest request, IReviewModerationService moderation) =>
        Results.Ok(ToResponse(await moderation.DecideAsync(OperatorRouteFilter.Current(httpContext), reviewId, request.Decision, httpContext.RequestAborted)));

    private static string CorrelationId(HttpContext httpContext) =>
        httpContext.Items[CorrelationIdMiddleware.ItemKey] as string ?? httpContext.TraceIdentifier;

    private static ReviewReplyResponse? Reply(string? text, DateTimeOffset? at) => text is not null && at is { } when ? new ReviewReplyResponse(text, when) : null;

    internal static RatingResponse ToResponse(RatingView r) => new(r.Count, r.Overall, r.Quality, r.Price, r.Time, r.Attitude);

    private static ReviewScoresResponse ToResponse(ReviewScores s) => new(s.Quality, s.Price, s.Time, s.Attitude, s.Overall);

    private static BusinessReviewResponse ToResponse(BusinessReviewView r) =>
        new(r.Id, r.ReviewerName, r.Source, ToResponse(r.Scores), r.Text, r.Status, r.CreatedAt, Reply(r.Reply, r.RepliedAt), r.OpenReports, r.ReportedByBusiness);

    private static ReviewRequestResponse ToResponse(ReviewRequestView r) => new(r.Id, r.Source, r.CustomerLabel, r.PhoneLast4, r.SentAt, r.ExpiresAt, r.UsedAt);

    private static BusinessVerificationResponse ToResponse(VerificationView v) =>
        new(v.Status, v.LicenceRequired, v.RegistrationNumberMasked, v.LicenceNumberMasked, v.SubmittedAt, v.DecidedAt, v.Note);

    private static VerificationQueueItemResponse ToResponse(VerificationQueueItem i) =>
        new(i.OrganizationId, i.Slug, i.DisplayName, i.Status, [.. i.Trades.Select(t => new TradeResponse(t.Id, t.Slug, t.Name, t.Licensed))], i.LicenceRequired, i.HasLicence, i.SubmittedAt, i.DecidedAt, i.PendingLicences);

    private static ModerationItemResponse ToResponse(ModerationItem m) =>
        new(m.ReviewId, m.OrganizationId, m.BusinessSlug, m.BusinessName, m.ReviewerName, ToResponse(m.Scores), m.Text, m.Status, m.CreatedAt, m.Reply,
            [.. m.Reports.Select(p => new ReviewReportResponse(p.Id, p.Reason, p.Note, p.ReportedBy, p.CreatedAt))]);
}
