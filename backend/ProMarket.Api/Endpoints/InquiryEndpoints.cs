using ProMarket.Api.Abuse;
using ProMarket.Api.Middleware;
using ProMarket.Api.Tenancy;
using ProMarket.Contracts.Api.Marketplace;
using ProMarket.Contracts.Api.Media;
using ProMarket.Platform.Modules.Media;
using ProMarket.Platform.BuildingBlocks.RateLimits;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Marketplace.Application;
using ProMarket.Platform.Modules.Marketplace.Domain;

namespace ProMarket.Api.Endpoints;

/// <summary>
/// Inquiries and their chat (docs/56 section 1, task M-5). The customer's routes are account routes under
/// `/api/v1/me/inquiries`, keyed by the caller's account; the business's are tenant routes under
/// `/api/v1/organizations/{organizationId}/inquiries` with `inquiries.manage`. The service holds the rules.
/// </summary>
public static class InquiryEndpoints
{
    public static IEndpointRouteBuilder MapInquiryEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var account = endpoints.MapAccountGroup();
        account.MapPost("/me/inquiries", CreateAsync).RequireTurnstile().WithName("createInquiry").Produces<InquiryResponse>(StatusCodes.Status201Created);
        account.MapGet("/me/inquiries", ListMineAsync).WithName("listMyInquiries").Produces<InquiryListResponse>();
        account.MapGet("/me/inquiries/{inquiryId:guid}", GetMineAsync).WithName("getMyInquiry").Produces<InquiryResponse>();
        account.MapPost("/me/inquiries/{inquiryId:guid}/messages", SendMineAsync).WithName("sendMyInquiryMessage").Produces<InquiryMessageResponse>(StatusCodes.Status201Created);
        // Photos (task INQ-2): a ticket, the file straight to storage, then finalize; then send its id in a message.
        account.MapPost("/me/inquiries/{inquiryId:guid}/photos", StartMinePhotoAsync).WithName("startMyInquiryPhotoUpload").Produces<MediaUploadTicketResponse>(StatusCodes.Status201Created);
        account.MapPost("/me/inquiries/{inquiryId:guid}/photos/{mediaId:guid}/finalize", FinalizeMinePhotoAsync).WithName("finalizeMyInquiryPhotoUpload").Produces<InquiryPhotoResponse>();
        account.MapPost("/me/inquiries/{inquiryId:guid}/read", ReadMineAsync).WithName("markMyInquiryRead").Produces(StatusCodes.Status204NoContent);
        account.MapPost("/me/inquiries/{inquiryId:guid}/close", CloseMineAsync).WithName("closeMyInquiry").Produces<InquiryResponse>();
        account.MapPost("/me/inquiries/{inquiryId:guid}/review-link", ReviewLinkAsync).WithName("openMyInquiryReviewLink").Produces<InquiryReviewLinkResponse>();

        var tenant = endpoints.MapTenantGroup();
        tenant.MapGet("/inquiries", ListForBusinessAsync).RequirePermission(Permissions.InquiriesManage).WithName("listBusinessInquiries").Produces<InquiryListResponse>();
        tenant.MapGet("/inquiries/{inquiryId:guid}", GetForBusinessAsync).RequirePermission(Permissions.InquiriesManage).WithName("getBusinessInquiry").Produces<InquiryResponse>();
        tenant.MapPost("/inquiries/{inquiryId:guid}/messages", SendForBusinessAsync).RequirePermission(Permissions.InquiriesManage).WithName("sendBusinessInquiryMessage").Produces<InquiryMessageResponse>(StatusCodes.Status201Created);
        tenant.MapPost("/inquiries/{inquiryId:guid}/photos", StartBusinessPhotoAsync).RequirePermission(Permissions.InquiriesManage).WithName("startBusinessInquiryPhotoUpload").Produces<MediaUploadTicketResponse>(StatusCodes.Status201Created);
        tenant.MapPost("/inquiries/{inquiryId:guid}/photos/{mediaId:guid}/finalize", FinalizeBusinessPhotoAsync).RequirePermission(Permissions.InquiriesManage).WithName("finalizeBusinessInquiryPhotoUpload").Produces<InquiryPhotoResponse>();
        tenant.MapPost("/inquiries/{inquiryId:guid}/read", ReadForBusinessAsync).RequirePermission(Permissions.InquiriesManage).WithName("markBusinessInquiryRead").Produces(StatusCodes.Status204NoContent);
        tenant.MapPut("/inquiries/{inquiryId:guid}/status", SetStatusAsync).RequirePermission(Permissions.InquiriesManage).WithName("setBusinessInquiryStatus").Produces<InquiryResponse>();

        return endpoints;
    }

    /// <summary>`INQUIRY_PHOTOS_PER_MESSAGE` (docs/56 section 1.2), told to the apps on every conversation.</summary>
    private static int PhotosPerMessage(HttpContext httpContext) =>
        httpContext.RequestServices.GetService<InquiryPhotoLimits>()?.PerMessage ?? InquiryPhotoLimits.DefaultPerMessage;

    private static async Task<IResult> CreateAsync(
        HttpContext httpContext,
        CreateInquiryRequest request,
        IAccountDirectory accounts,
        IInquiryService inquiries,
        IClientRateLimiter limiter)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        if (caller is null)
        {
            return problem!;
        }

        if (ClientAddress.Of(httpContext) is { } address)
        {
            await limiter.HitAsync("inquiry.create.ip", address, InquiryRules.InquiriesPerAddressPerHour, httpContext.RequestAborted);
        }

        var created = await inquiries.CreateAsync(
            caller,
            Correlation(httpContext),
            new InquiryDraft(request.BusinessSlug, request.TradeId, request.CityId, request.Description, request.Urgency, request.PreferredTime, request.Neighbourhood, request.WhatsAppOptIn ?? false),
            httpContext.RequestAborted);
        return Results.Created($"/api/v1/me/inquiries/{created.Id}", ToResponse(created, PhotosPerMessage(httpContext)));
    }

    private static async Task<IResult> ListMineAsync(HttpContext httpContext, IAccountDirectory accounts, IInquiryService inquiries)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        return caller is null ? problem! : Results.Ok(ToResponse(await inquiries.ListMineAsync(caller, httpContext.RequestAborted)));
    }

    private static async Task<IResult> GetMineAsync(HttpContext httpContext, Guid inquiryId, IAccountDirectory accounts, IInquiryService inquiries)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        return caller is null ? problem! : Results.Ok(ToResponse(await inquiries.GetMineAsync(caller, inquiryId, httpContext.RequestAborted), PhotosPerMessage(httpContext)));
    }

    private static async Task<IResult> SendMineAsync(
        HttpContext httpContext,
        Guid inquiryId,
        InquiryMessageRequest request,
        IAccountDirectory accounts,
        IInquiryService inquiries,
        IClientRateLimiter limiter)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        if (caller is null)
        {
            return problem!;
        }

        await limiter.HitAsync("inquiry.message.user", caller.UserAccountId.ToString(), InquiryRules.MessagesPerHour, httpContext.RequestAborted);
        var message = await inquiries.SendAsCustomerAsync(caller, inquiryId, request.Body, httpContext.RequestAborted, request.MediaIds);
        return Results.Created($"/api/v1/me/inquiries/{inquiryId}", ToResponse(message, null));
    }

    private static async Task<IResult> StartMinePhotoAsync(
        HttpContext httpContext, Guid inquiryId, InquiryPhotoUploadRequest request, IAccountDirectory accounts, IInquiryPhotoService photos)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        if (caller is null)
        {
            return problem!;
        }

        var ticket = await photos.StartAsCustomerAsync(caller, inquiryId, request.ContentType, request.Bytes, httpContext.RequestAborted);
        return Results.Created($"/api/v1/me/inquiries/{inquiryId}/photos/{ticket.MediaId}", TicketResponse(ticket));
    }

    private static async Task<IResult> FinalizeMinePhotoAsync(HttpContext httpContext, Guid inquiryId, Guid mediaId, IAccountDirectory accounts, IInquiryPhotoService photos)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        return caller is null
            ? problem!
            : Results.Ok(PhotoResponse(await photos.FinalizeAsCustomerAsync(caller, Correlation(httpContext), inquiryId, mediaId, httpContext.RequestAborted)));
    }

    private static async Task<IResult> StartBusinessPhotoAsync(HttpContext httpContext, Guid inquiryId, InquiryPhotoUploadRequest request, IInquiryPhotoService photos)
    {
        var tenant = TenantRouteFilter.Current(httpContext);
        var ticket = await photos.StartForBusinessAsync(tenant, inquiryId, request.ContentType, request.Bytes, httpContext.RequestAborted);
        return Results.Created($"/api/v1/organizations/{tenant.OrganizationId}/inquiries/{inquiryId}/photos/{ticket.MediaId}", TicketResponse(ticket));
    }

    private static async Task<IResult> FinalizeBusinessPhotoAsync(HttpContext httpContext, Guid inquiryId, Guid mediaId, IInquiryPhotoService photos) =>
        Results.Ok(PhotoResponse(await photos.FinalizeForBusinessAsync(TenantRouteFilter.Current(httpContext), inquiryId, mediaId, httpContext.RequestAborted)));

    private static MediaUploadTicketResponse TicketResponse(UploadTicketView ticket) =>
        new(ticket.MediaId, new MediaUploadFormResponse(ticket.UploadForm.Url, ticket.UploadForm.Fields), ticket.MaxBytes, ticket.ContentType, ticket.ExpiresAt);

    private static InquiryPhotoResponse PhotoResponse(InquiryPhotoView photo) =>
        new(photo.MediaId, MediaLinks.UrlFor(photo.OrganizationId, photo.MediaId), MediaLinks.UrlFor(photo.OrganizationId, photo.MediaId, small: true), photo.Width, photo.Height);

    private static async Task<IResult> ReadMineAsync(HttpContext httpContext, Guid inquiryId, IAccountDirectory accounts, IInquiryService inquiries)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        if (caller is null)
        {
            return problem!;
        }

        await inquiries.MarkReadAsCustomerAsync(caller, inquiryId, httpContext.RequestAborted);
        return Results.NoContent();
    }

    private static async Task<IResult> CloseMineAsync(HttpContext httpContext, Guid inquiryId, IAccountDirectory accounts, IInquiryService inquiries)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        return caller is null
            ? problem!
            : Results.Ok(ToResponse(await inquiries.CloseAsCustomerAsync(caller, Correlation(httpContext), inquiryId, httpContext.RequestAborted), PhotosPerMessage(httpContext)));
    }

    private static async Task<IResult> ReviewLinkAsync(HttpContext httpContext, Guid inquiryId, IAccountDirectory accounts, IInquiryService inquiries)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        if (caller is null)
        {
            return problem!;
        }

        var token = await inquiries.OpenReviewLinkAsync(caller, inquiryId, httpContext.RequestAborted);
        httpContext.Response.Headers.CacheControl = "no-store";
        return Results.Ok(new InquiryReviewLinkResponse(token));
    }

    private static async Task<IResult> ListForBusinessAsync(HttpContext httpContext, string? status, IInquiryService inquiries) =>
        Results.Ok(ToResponse(await inquiries.ListForBusinessAsync(TenantRouteFilter.Current(httpContext), status, httpContext.RequestAborted)));

    private static async Task<IResult> GetForBusinessAsync(HttpContext httpContext, Guid inquiryId, IInquiryService inquiries) =>
        Results.Ok(ToResponse(await inquiries.GetForBusinessAsync(TenantRouteFilter.Current(httpContext), inquiryId, httpContext.RequestAborted), PhotosPerMessage(httpContext)));

    private static async Task<IResult> SendForBusinessAsync(
        HttpContext httpContext,
        Guid inquiryId,
        InquiryMessageRequest request,
        IInquiryService inquiries,
        IClientRateLimiter limiter)
    {
        var tenant = TenantRouteFilter.Current(httpContext);
        await limiter.HitAsync("inquiry.message.user", tenant.UserAccountId.ToString(), InquiryRules.MessagesPerHour, httpContext.RequestAborted);
        var message = await inquiries.SendAsBusinessAsync(tenant, inquiryId, request.Body, httpContext.RequestAborted, request.MediaIds);
        return Results.Created($"/api/v1/organizations/{tenant.OrganizationId}/inquiries/{inquiryId}", ToResponse(message, null));
    }

    private static async Task<IResult> ReadForBusinessAsync(HttpContext httpContext, Guid inquiryId, IInquiryService inquiries)
    {
        await inquiries.MarkReadAsBusinessAsync(TenantRouteFilter.Current(httpContext), inquiryId, httpContext.RequestAborted);
        return Results.NoContent();
    }

    private static async Task<IResult> SetStatusAsync(HttpContext httpContext, Guid inquiryId, InquiryStatusRequest request, IInquiryService inquiries) =>
        Results.Ok(ToResponse(await inquiries.SetStatusAsync(TenantRouteFilter.Current(httpContext), inquiryId, request.Status, httpContext.RequestAborted), PhotosPerMessage(httpContext)));

    private static string Correlation(HttpContext httpContext) =>
        httpContext.Items[CorrelationIdMiddleware.ItemKey] as string ?? httpContext.TraceIdentifier;

    private static InquiryListResponse ToResponse(InquiryListView list) =>
        new(
            [.. list.Items.Select(i => new InquirySummaryResponse(
                i.Id,
                i.Status,
                i.Urgency,
                new TradeResponse(i.Trade.Id, i.Trade.Slug, i.Trade.Name, i.Trade.Licensed),
                new CityResponse(i.City.Id, i.City.Slug, i.City.Name, i.City.Area),
                i.Preview,
                i.LastAuthor,
                i.LastMessageAt,
                i.CreatedAt,
                i.Unread,
                i.Business is { } b ? new InquiryBusinessResponse(b.Slug, b.DisplayName) : null,
                i.CustomerName))],
            list.UnreadConversations,
            list.NewCount);

    private static InquiryResponse ToResponse(InquiryDetailView d, int photosPerMessage) =>
        new(
            d.Id,
            d.Status,
            d.Urgency,
            d.PreferredTime,
            d.Neighbourhood,
            new TradeResponse(d.Trade.Id, d.Trade.Slug, d.Trade.Name, d.Trade.Licensed),
            new CityResponse(d.City.Id, d.City.Slug, d.City.Name, d.City.Area),
            d.Description,
            d.CreatedAt,
            d.FirstReplyAt,
            d.OtherSideReadAt,
            [.. d.Messages.Select(m => ToResponse(m, d.OrganizationId))],
            d.Business is { } b ? new InquiryBusinessResponse(b.Slug, b.DisplayName) : null,
            d.Customer is { } c ? new InquiryCustomerResponse(c.DisplayName, c.Email, c.Phone) : null,
            d.ReviewAvailable,
            photosPerMessage);

    private static InquiryMessageResponse ToResponse(InquiryMessageView m, Guid? organizationId) =>
        (m.OrganizationId ?? organizationId) is { } org
            ? new(m.Id, m.Author, m.Body, MediaLinks.UrlFor(org, m.MediaId), m.CreatedAt, MediaLinks.UrlFor(org, m.MediaId, small: true))
            : new(m.Id, m.Author, m.Body, null, m.CreatedAt);
}
