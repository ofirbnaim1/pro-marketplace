using ProMarket.Api.Middleware;
using ProMarket.Api.Tenancy;
using ProMarket.Contracts.Api.Marketplace;
using ProMarket.Contracts.Api.Platform;
using ProMarket.Platform.BuildingBlocks.RateLimits;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Marketplace.Application;
using ProMarket.Platform.Modules.Marketplace.Domain;

namespace ProMarket.Api.Endpoints;

/// <summary>
/// Trust (task TRUST-1, docs/55 sections 9 and 10): complaints about a job (the customer's routes under
/// `/api/v1/me`, the business's under `/api/v1/organizations/{organizationId}`, the operator's under
/// `/api/v1/platform/marketplace`) and trade licences with the "מורשה" badge (the owner's screen and the operator's case).
/// The services hold the rules; these handlers translate HTTP.
/// </summary>
public static class TrustEndpoints
{
    public static IEndpointRouteBuilder MapTrustEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var account = endpoints.MapAccountGroup();
        account.MapPost("/me/inquiries/{inquiryId:guid}/complaints", CreateComplaintAsync).WithName("createComplaint").Produces<ComplaintResponse>(StatusCodes.Status201Created);
        account.MapGet("/me/complaints", ListMyComplaintsAsync).WithName("listMyComplaints").Produces<ComplaintListResponse>();
        account.MapGet("/me/complaints/{complaintId:guid}", GetMyComplaintAsync).WithName("getMyComplaint").Produces<ComplaintResponse>();

        var tenant = endpoints.MapTenantGroup();
        tenant.MapGet("/complaints", ListBusinessComplaintsAsync).RequirePermission(Permissions.InquiriesManage).WithName("listBusinessComplaints").Produces<ComplaintListResponse>();
        tenant.MapGet("/complaints/{complaintId:guid}", GetBusinessComplaintAsync).RequirePermission(Permissions.InquiriesManage).WithName("getBusinessComplaint").Produces<ComplaintResponse>();
        tenant.MapPost("/complaints/{complaintId:guid}/answer", AnswerComplaintAsync).RequirePermission(Permissions.MarketplacePageEdit).WithName("answerComplaint").Produces<ComplaintResponse>();
        tenant.MapGet("/business/licences", ListLicencesAsync).RequirePermission(Permissions.MarketplacePageEdit).WithName("listBusinessLicences").Produces<LicenceListResponse>();
        tenant.MapPost("/business/licences", SubmitLicenceAsync).RequirePermission(Permissions.MarketplacePageEdit).WithName("submitBusinessLicence").Produces<LicenceTradeResponse>();

        var platform = endpoints.MapPlatformGroup();
        platform.MapGet("/marketplace/complaints", ComplaintQueueAsync).WithName("platformListComplaints").Produces<ComplaintListResponse>();
        platform.MapPost("/marketplace/complaints/{complaintId:guid}/decision", DecideComplaintAsync).WithName("platformDecideComplaint").Produces<ComplaintResponse>();
        platform.MapGet("/marketplace/verifications/{organizationId:guid}/licences", LicenceCaseAsync).WithName("platformGetLicences").Produces<LicenceCaseListResponse>();
        platform.MapPost("/marketplace/verifications/{organizationId:guid}/licences/{licenceId:guid}/decision", DecideLicenceAsync).WithName("platformDecideLicence").Produces<LicenceCaseResponse>();

        return endpoints;
    }

    private static async Task<IResult> CreateComplaintAsync(
        HttpContext httpContext, Guid inquiryId, CreateComplaintRequest request, IAccountDirectory accounts, IComplaintService complaints, IClientRateLimiter limiter)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        if (caller is null)
        {
            return problem!;
        }

        await limiter.HitAsync("complaint.write.user", caller.UserAccountId.ToString(), ComplaintRules.WritesPerUserPerHour, httpContext.RequestAborted);
        var created = await complaints.CreateAsync(caller, Correlation(httpContext), inquiryId, request.Category, request.Description, request.MediaIds, httpContext.RequestAborted);
        return Results.Created($"/api/v1/me/complaints/{created.Id}", ToResponse(created, forOperator: false));
    }

    private static async Task<IResult> ListMyComplaintsAsync(HttpContext httpContext, Guid? inquiryId, IAccountDirectory accounts, IComplaintService complaints)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        return caller is null ? problem! : Results.Ok(ToResponse(await complaints.ListMineAsync(caller, inquiryId, httpContext.RequestAborted), forOperator: false));
    }

    private static async Task<IResult> GetMyComplaintAsync(HttpContext httpContext, Guid complaintId, IAccountDirectory accounts, IComplaintService complaints)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        return caller is null ? problem! : Results.Ok(ToResponse(await complaints.GetMineAsync(caller, complaintId, httpContext.RequestAborted), forOperator: false));
    }

    private static async Task<IResult> ListBusinessComplaintsAsync(HttpContext httpContext, string? status, IComplaintService complaints) =>
        Results.Ok(ToResponse(await complaints.ListForBusinessAsync(TenantRouteFilter.Current(httpContext), status, httpContext.RequestAborted), forOperator: false));

    private static async Task<IResult> GetBusinessComplaintAsync(HttpContext httpContext, Guid complaintId, IComplaintService complaints) =>
        Results.Ok(ToResponse(await complaints.GetForBusinessAsync(TenantRouteFilter.Current(httpContext), complaintId, httpContext.RequestAborted), forOperator: false));

    private static async Task<IResult> AnswerComplaintAsync(HttpContext httpContext, Guid complaintId, AnswerComplaintRequest request, IComplaintService complaints) =>
        Results.Ok(ToResponse(await complaints.AnswerAsync(TenantRouteFilter.Current(httpContext), complaintId, request.Answer, httpContext.RequestAborted), forOperator: false));

    private static async Task<IResult> ComplaintQueueAsync(HttpContext httpContext, string? status, IComplaintService complaints)
    {
        httpContext.Response.Headers.CacheControl = "no-store";
        return Results.Ok(ToResponse(await complaints.QueueAsync(status, httpContext.RequestAborted), forOperator: true));
    }

    private static async Task<IResult> DecideComplaintAsync(HttpContext httpContext, Guid complaintId, DecideComplaintRequest request, IComplaintService complaints) =>
        Results.Ok(ToResponse(await complaints.DecideAsync(OperatorRouteFilter.Current(httpContext), complaintId, request.Outcome, request.Note, httpContext.RequestAborted), forOperator: true));

    private static async Task<IResult> ListLicencesAsync(HttpContext httpContext, ILicenceService licences)
    {
        var tenant = TenantRouteFilter.Current(httpContext);
        var list = await licences.ListAsync(tenant, httpContext.RequestAborted);
        return Results.Ok(new LicenceListResponse([.. list.Items.Select(i => ToResponse(i, tenant.OrganizationId))], list.RequiredForListing));
    }

    private static async Task<IResult> SubmitLicenceAsync(HttpContext httpContext, SubmitLicenceRequest request, ILicenceService licences)
    {
        var tenant = TenantRouteFilter.Current(httpContext);
        var saved = await licences.SubmitAsync(
            tenant, new LicenceDraft(request.TradeId, request.LicenceType, request.Number, request.HolderName, request.ExpiresOn, request.PhotoMediaId), httpContext.RequestAborted);
        return Results.Ok(ToResponse(saved, tenant.OrganizationId));
    }

    private static async Task<IResult> LicenceCaseAsync(HttpContext httpContext, Guid organizationId, ILicenceService licences)
    {
        var found = await licences.CaseAsync(OperatorRouteFilter.Current(httpContext), organizationId, httpContext.RequestAborted);
        httpContext.Response.Headers.CacheControl = "no-store";
        return Results.Ok(new LicenceCaseListResponse([.. found.Items.Select(i => ToResponse(i, found.OrganizationId))]));
    }

    private static async Task<IResult> DecideLicenceAsync(HttpContext httpContext, Guid organizationId, Guid licenceId, LicenceDecisionRequest request, ILicenceService licences) =>
        Results.Ok(ToResponse(await licences.DecideAsync(OperatorRouteFilter.Current(httpContext), organizationId, licenceId, request.Decision, request.Reason, httpContext.RequestAborted), organizationId));

    private static string Correlation(HttpContext httpContext) =>
        httpContext.Items[CorrelationIdMiddleware.ItemKey] as string ?? httpContext.TraceIdentifier;

    private static TradeResponse ToResponse(TradeView t) => new(t.Id, t.Slug, t.Name, t.Licensed);

    private static ComplaintListResponse ToResponse(ComplaintListView list, bool forOperator) =>
        new([.. list.Items.Select(c => ToResponse(c, forOperator))], list.OpenCount);

    private static ComplaintResponse ToResponse(ComplaintView c, bool forOperator) =>
        new(
            c.Id,
            c.InquiryId,
            c.Category,
            c.Description,
            c.Status,
            [.. c.PhotoIds.Select(id => new ComplaintPhotoResponse(id, MediaLinks.UrlFor(c.OrganizationId, id), MediaLinks.UrlFor(c.OrganizationId, id, small: true)))],
            c.BusinessAnswer,
            c.BusinessAnsweredAt,
            c.BusinessDueAt,
            c.DecisionDueAt,
            c.Outcome,
            c.OutcomeNote,
            c.ClosedAt,
            c.CreatedAt,
            ToResponse(c.Trade),
            c.Business is { } b ? new InquiryBusinessResponse(b.Slug, b.DisplayName) : null,
            c.CustomerName,
            forOperator ? c.OrganizationId : null,
            c.BusinessOpenCount,
            c.BusinessTotalCount);

    private static LicenceTradeResponse ToResponse(LicenceTradeView i, Guid organizationId) =>
        new(
            ToResponse(i.Trade),
            i.LicenceLabel,
            i.Licence is { } l
                ? new LicenceResponse(l.Id, l.LicenceType, l.NumberMasked, l.HolderName, l.ExpiresOn, l.Status, MediaLinks.UrlFor(organizationId, l.PhotoMediaId), l.DecisionNote, l.SubmittedAt, l.DecidedAt)
                : null);

    private static LicenceCaseResponse ToResponse(LicenceCase l, Guid organizationId) =>
        new(l.Id, ToResponse(l.Trade), l.LicenceType, l.Number, l.HolderName, l.ExpiresOn, l.Status, MediaLinks.UrlFor(organizationId, l.PhotoMediaId), l.DecisionNote, l.SubmittedAt, l.DecidedAt, l.CheckUrl, l.CheckHint);
}
