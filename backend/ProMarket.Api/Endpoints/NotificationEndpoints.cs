using System.Globalization;
using Microsoft.AspNetCore.Mvc;
using ProMarket.Api.Tenancy;
using ProMarket.Contracts.Api.Notifications;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Notifications.Application;
using ProMarket.Platform.Modules.Notifications.Domain;
using ProMarket.Platform.Modules.Notifications.Infrastructure;

namespace ProMarket.Api.Endpoints;

/// <summary>
/// A member's in-app inbox, their notification preferences and the studio's quiet hours and reminder timing (docs/30 sections 7 and
/// 9), the member's push devices and the environment's VAPID public key (section 4.3).
/// </summary>
public static class NotificationEndpoints
{
    public static IEndpointRouteBuilder MapNotificationEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var tenant = endpoints.MapTenantGroup();

        tenant.MapGet("/me/notifications", ListInboxAsync).RequirePermission(Permissions.OrganizationView).WithName("listMyNotifications").Produces<InboxPageResponse>();
        tenant.MapPost("/me/notifications/read-all", MarkAllReadAsync).RequirePermission(Permissions.OrganizationView).WithName("markAllNotificationsRead").Produces(StatusCodes.Status204NoContent);
        tenant.MapPost("/me/notifications/{itemId:guid}/read", MarkReadAsync).RequirePermission(Permissions.OrganizationView).WithName("markNotificationRead").Produces(StatusCodes.Status204NoContent);
        tenant.MapGet("/me/notification-preferences", GetMineAsync).RequirePermission(Permissions.OrganizationView).WithName("getMyNotificationPreferences").Produces<NotificationPreferencesResponse>();
        tenant.MapPut("/me/notification-preferences", UpdateMineAsync).RequirePermission(Permissions.OrganizationView).WithName("updateMyNotificationPreferences").Produces<NotificationPreferencesResponse>();
        tenant.MapGet("/notification-settings", GetSettingsAsync).RequirePermission(Permissions.OrganizationView).WithName("getNotificationSettings").Produces<NotificationSettingsResponse>();
        tenant.MapPut("/notification-settings", UpdateSettingsAsync).RequirePermission(Permissions.OrganizationSettingsManage).WithName("updateNotificationSettings").Produces<NotificationSettingsResponse>();
        tenant.MapGet("/me/push-subscriptions", ListDevicesAsync).RequirePermission(Permissions.OrganizationView).WithName("listMyPushSubscriptions").Produces<PushSubscriptionListResponse>();
        tenant.MapPost("/me/push-subscriptions", CreateDeviceAsync).RequirePermission(Permissions.OrganizationView).WithName("createMyPushSubscription").Produces<PushSubscriptionResponse>(StatusCodes.Status201Created);
        tenant.MapDelete("/me/push-subscriptions/{subscriptionId:guid}", DeleteDeviceAsync).RequirePermission(Permissions.OrganizationView).WithName("deleteMyPushSubscription").Produces(StatusCodes.Status204NoContent);
        tenant.MapGet("/notification-templates", ListTemplatesAsync).RequirePermission(Permissions.OrganizationSettingsManage).WithName("listNotificationTemplates").Produces<NotificationTemplateListResponse>();
        tenant.MapGet("/notification-templates/{kind}", GetTemplateAsync).RequirePermission(Permissions.OrganizationSettingsManage).WithName("getNotificationTemplate").Produces<NotificationTemplateResponse>();
        tenant.MapPut("/notification-templates/{kind}", UpdateTemplateAsync).RequirePermission(Permissions.OrganizationSettingsManage).WithName("updateNotificationTemplate").Produces<NotificationTemplateResponse>();
        tenant.MapGet("/announcements", GetAnnouncementAllowanceAsync).RequirePermission(Permissions.MembersView).WithName("getAnnouncementAllowance").Produces<AnnouncementAllowanceResponse>();
        tenant.MapPost("/announcements", SendAnnouncementAsync).RequirePermission(Permissions.MembersView).WithName("sendAnnouncement").Produces<AnnouncementResponse>(StatusCodes.Status201Created);
        tenant.MapGet("/people/{personId:guid}/deliveries", ListDeliveriesAsync).RequirePermission(Permissions.PeopleView).WithName("listPersonDeliveries").Produces<DeliveryListResponse>();
        var account = endpoints.MapAccountGroup();
        account.MapGet("/push/vapid-public-key", VapidPublicKeyAsync).WithName("getVapidPublicKey").Produces<VapidPublicKeyResponse>();

        // A marketplace customer's preferences and devices, for every business at once (no membership needed).
        account.MapGet("/me/notification-preferences", GetAccountPreferencesAsync).WithName("getMyAccountNotificationPreferences").Produces<AccountNotificationPreferencesResponse>();
        account.MapPut("/me/notification-preferences", UpdateAccountPreferencesAsync).WithName("updateMyAccountNotificationPreferences").Produces<AccountNotificationPreferencesResponse>();
        account.MapGet("/me/push-subscriptions", ListAccountDevicesAsync).WithName("listMyAccountPushSubscriptions").Produces<PushSubscriptionListResponse>();
        account.MapPost("/me/push-subscriptions", CreateAccountDeviceAsync).WithName("createMyAccountPushSubscription").Produces<PushSubscriptionResponse>(StatusCodes.Status201Created);
        account.MapDelete("/me/push-subscriptions/{subscriptionId:guid}", DeleteAccountDeviceAsync).WithName("deleteMyAccountPushSubscription").Produces(StatusCodes.Status204NoContent);

        return endpoints;
    }

    private static async Task<IResult> ListInboxAsync(HttpContext httpContext, Guid? before, int? limit, IInboxService inbox)
    {
        var page = await inbox.ListInboxAsync(TenantRouteFilter.Current(httpContext), before, limit ?? 50, httpContext.RequestAborted);
        return Results.Ok(ToResponse(page));
    }

    internal static InboxPageResponse ToResponse(InboxPage page) =>
        new(
            [.. page.Items.Select(i => new InboxItemResponse(
                i.Id,
                i.Kind,
                new InboxItemDataResponse(i.SessionId, i.BookingId, i.PassId),
                i.CreatedAt,
                i.ReadAt,
                i.SessionId is { } id && i.SessionStartsAt is { } at && i.SessionLocalDate is { } day
                    ? new InboxSessionResponse(id, at, i.ClassTypeName ?? "", day, i.SessionStatus ?? "scheduled", i.RoomName, i.InstructorName)
                    : null,
                i.Text,
                i.Title,
                i.Body))],
            page.UnreadCount,
            page.NextBefore);

    private static async Task<IResult> MarkReadAsync(HttpContext httpContext, Guid itemId, IInboxService inbox)
    {
        await inbox.MarkReadAsync(TenantRouteFilter.Current(httpContext), itemId, httpContext.RequestAborted);
        return Results.NoContent();
    }

    private static async Task<IResult> MarkAllReadAsync(HttpContext httpContext, IInboxService inbox)
    {
        await inbox.MarkAllReadAsync(TenantRouteFilter.Current(httpContext), httpContext.RequestAborted);
        return Results.NoContent();
    }

    private static async Task<IResult> GetMineAsync(HttpContext httpContext, INotificationPreferencesService preferences) =>
        Results.Ok(ToResponse(await preferences.GetMineAsync(TenantRouteFilter.Current(httpContext), httpContext.RequestAborted)));

    private static async Task<IResult> UpdateMineAsync(
        HttpContext httpContext,
        NotificationPreferencesInput request,
        [FromHeader(Name = "If-Match")] string? ifMatch,
        INotificationPreferencesService preferences)
    {
        var groups = (request.Groups ?? throw Required("groups"))
            .Select(g =>
            {
                var channels = g.Channels ?? throw Required("groups");
                return new GroupChannels(g.Group ?? throw Required("groups"), channels.Inbox ?? throw Required("groups"), channels.Push ?? throw Required("groups"));
            })
            .ToList();
        var r = request.Reminders ?? throw Required("reminders");
        var change = new NotificationPreferencesChange(
            groups,
            new ReminderSet(
                r.ClassTomorrow ?? throw Required("reminders"),
                r.ClassSoon ?? throw Required("reminders"),
                r.PassEnding ?? throw Required("reminders"),
                r.EntriesLow ?? throw Required("reminders")),
            request.QuietHours is { } q ? Window(q) : null);
        var updated = await preferences.UpdateMineAsync(TenantRouteFilter.Current(httpContext), change, OrganizationEndpoints.ParseVersion(ifMatch), httpContext.RequestAborted);
        return Results.Ok(ToResponse(updated));
    }

    private static async Task<IResult> GetSettingsAsync(HttpContext httpContext, INotificationPreferencesService preferences) =>
        Results.Ok(ToResponse(await preferences.GetSettingsAsync(TenantRouteFilter.Current(httpContext), httpContext.RequestAborted)));

    private static async Task<IResult> UpdateSettingsAsync(
        HttpContext httpContext,
        NotificationSettingsInput request,
        [FromHeader(Name = "If-Match")] string? ifMatch,
        INotificationPreferencesService preferences)
    {
        var quiet = Window(request.QuietHours ?? throw Required("quietHours"));
        var r = request.Reminders ?? throw Required("reminders");
        var tomorrow = r.ClassTomorrow ?? throw Required("reminders.classTomorrow");
        var soon = r.ClassSoon ?? throw Required("reminders.classSoon");
        var ending = r.PassEnding ?? throw Required("reminders.passEnding");
        var low = r.EntriesLow ?? throw Required("reminders.entriesLow");
        var timing = new ReminderTimingView(
            tomorrow.Enabled ?? throw Required("reminders.classTomorrow.enabled"),
            Time(tomorrow.SendAtLocal ?? throw Required("reminders.classTomorrow.sendAtLocal"), "reminders.classTomorrow.sendAtLocal"),
            soon.Enabled ?? throw Required("reminders.classSoon.enabled"),
            soon.HoursBefore ?? throw Required("reminders.classSoon.hoursBefore"),
            ending.Enabled ?? throw Required("reminders.passEnding.enabled"),
            ending.DaysBefore ?? throw Required("reminders.passEnding.daysBefore"),
            low.Enabled ?? throw Required("reminders.entriesLow.enabled"),
            low.EntriesLeft ?? throw Required("reminders.entriesLow.entriesLeft"));
        var updated = await preferences.UpdateSettingsAsync(TenantRouteFilter.Current(httpContext), quiet, timing, OrganizationEndpoints.ParseVersion(ifMatch), httpContext.RequestAborted);
        return Results.Ok(ToResponse(updated));
    }

    private static async Task<IResult> ListTemplatesAsync(HttpContext httpContext, INotificationTemplateService templates) =>
        Results.Ok(new NotificationTemplateListResponse(
            [.. (await templates.ListAsync(TenantRouteFilter.Current(httpContext), httpContext.RequestAborted))
                .Select(t => new NotificationTemplateSummaryDto(t.Kind, t.Group, t.Customized, t.UpdatedAt))]));

    private static async Task<IResult> GetTemplateAsync(HttpContext httpContext, string kind, string? locale, INotificationTemplateService templates) =>
        Results.Ok(ToTemplateResponse(await templates.GetAsync(TenantRouteFilter.Current(httpContext), kind, locale ?? TemplateCatalog.DefaultLocale, httpContext.RequestAborted)));

    private static async Task<IResult> UpdateTemplateAsync(
        HttpContext httpContext,
        string kind,
        NotificationTemplateInput request,
        [FromHeader(Name = "If-Match")] string? ifMatch,
        INotificationTemplateService templates)
    {
        var updated = await templates.UpdateAsync(
            TenantRouteFilter.Current(httpContext),
            kind,
            request.Locale ?? throw Required("locale"),
            Words(request.Inbox, "inbox"),
            Words(request.Push, "push"),
            OrganizationEndpoints.ParseVersion(ifMatch),
            httpContext.RequestAborted);
        return Results.Ok(ToTemplateResponse(updated));
    }

    private static TemplateWords? Words(TemplateTextInputDto? input, string field) =>
        input is null ? null : new(input.Subject ?? throw Required($"{field}.subject"), input.Body ?? throw Required($"{field}.body"));

    private static NotificationTemplateResponse ToTemplateResponse(NotificationTemplateView t) =>
        new(
            t.Kind.Kind,
            t.Kind.Group,
            t.Locale,
            t.Kind.Variables,
            TemplateCatalog.SampleValues.Where(v => t.Kind.Variables.Contains(v.Key)).ToDictionary(v => v.Key, v => v.Value),
            new NotificationTemplateChannelsResponse(ToTextResponse(t.Inbox), ToTextResponse(t.Push)),
            t.Version.ToString(CultureInfo.InvariantCulture));

    private static TemplateTextResponse ToTextResponse(TemplateChannelView c) =>
        new(c.Words.Subject, c.Words.Body, c.Studio ? "studio" : "default", c.StudioVersion, new TemplatePreviewDto(c.Preview.Subject, c.Preview.Body));

    private static async Task<IResult> GetAnnouncementAllowanceAsync(HttpContext httpContext, IAnnouncementService announcements)
    {
        var a = await announcements.GetAllowanceAsync(TenantRouteFilter.Current(httpContext), httpContext.RequestAborted);
        return Results.Ok(new AnnouncementAllowanceResponse(a.Recipients, a.MaxRecipients, a.SentToday, a.DailyLimit));
    }

    private static async Task<IResult> SendAnnouncementAsync(HttpContext httpContext, AnnouncementInput request, IAnnouncementService announcements)
    {
        var sent = await announcements.SendAsync(TenantRouteFilter.Current(httpContext), request.Subject, request.Body, httpContext.RequestAborted);
        return Results.Created((string?)null, new AnnouncementResponse(sent.Id, sent.Recipients, sent.SentAt, sent.SentToday, sent.DailyLimit));
    }

    private static async Task<IResult> ListDeliveriesAsync(HttpContext httpContext, Guid personId, IDeliveryLogService deliveries) =>
        Results.Ok(new DeliveryListResponse([.. (await deliveries.ListAsync(TenantRouteFilter.Current(httpContext), personId, httpContext.RequestAborted))
            .Select(d => new DeliveryResponse(d.Id, d.Kind, d.Channel, d.Status, d.Reason, d.Attempts, d.CreatedAt, d.UpdatedAt))]));

    private static async Task<IResult> ListDevicesAsync(HttpContext httpContext, IPushSubscriptionService devices) =>
        Results.Ok(new PushSubscriptionListResponse([.. (await devices.ListMineAsync(TenantRouteFilter.Current(httpContext), httpContext.RequestAborted)).Select(ToResponse)]));

    private static async Task<IResult> CreateDeviceAsync(HttpContext httpContext, CreatePushSubscriptionRequest request, IPushSubscriptionService devices)
    {
        var (subscription, created) = await devices.CreateMineAsync(
            TenantRouteFilter.Current(httpContext),
            request.Endpoint ?? throw Required("endpoint"),
            request.Keys?.P256dh ?? throw Required("keys"),
            request.Keys.Auth ?? throw Required("keys"),
            request.DeviceLabel ?? throw Required("deviceLabel"),
            httpContext.RequestAborted);
        return created ? Results.Created((string?)null, ToResponse(subscription)) : Results.Ok(ToResponse(subscription));
    }

    private static async Task<IResult> DeleteDeviceAsync(HttpContext httpContext, Guid subscriptionId, IPushSubscriptionService devices)
    {
        await devices.DeleteMineAsync(TenantRouteFilter.Current(httpContext), subscriptionId, httpContext.RequestAborted);
        return Results.NoContent();
    }

    private static async Task<IResult> GetAccountPreferencesAsync(HttpContext httpContext, IAccountDirectory accounts, IAccountNotificationService service)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        return caller is null ? problem! : Results.Ok(ToAccountResponse(await service.GetPreferencesAsync(caller, httpContext.RequestAborted)));
    }

    private static async Task<IResult> UpdateAccountPreferencesAsync(
        HttpContext httpContext,
        AccountNotificationPreferencesInput request,
        [FromHeader(Name = "If-Match")] string? ifMatch,
        IAccountDirectory accounts,
        IAccountNotificationService service)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        if (caller is null)
        {
            return problem!;
        }

        var updated = await service.UpdatePreferencesAsync(
            caller,
            request.InquiryRepliesPush ?? throw Required("inquiryRepliesPush"),
            request.ReviewRequestsPush ?? throw Required("reviewRequestsPush"),
            OrganizationEndpoints.ParseVersion(ifMatch),
            httpContext.RequestAborted);
        return Results.Ok(ToAccountResponse(updated));
    }

    private static async Task<IResult> ListAccountDevicesAsync(HttpContext httpContext, IAccountDirectory accounts, IAccountNotificationService service)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        return caller is null
            ? problem!
            : Results.Ok(new PushSubscriptionListResponse([.. (await service.ListDevicesAsync(caller, httpContext.RequestAborted)).Select(ToResponse)]));
    }

    private static async Task<IResult> CreateAccountDeviceAsync(HttpContext httpContext, CreatePushSubscriptionRequest request, IAccountDirectory accounts, IAccountNotificationService service)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        if (caller is null)
        {
            return problem!;
        }

        var (subscription, created) = await service.AddDeviceAsync(caller, request.Endpoint, request.Keys?.P256dh, request.Keys?.Auth, request.DeviceLabel, httpContext.RequestAborted);
        return created ? Results.Created((string?)null, ToResponse(subscription)) : Results.Ok(ToResponse(subscription));
    }

    private static async Task<IResult> DeleteAccountDeviceAsync(HttpContext httpContext, Guid subscriptionId, IAccountDirectory accounts, IAccountNotificationService service)
    {
        var (caller, problem) = await CallerAccount.ResolveAsync(httpContext, accounts);
        if (caller is null)
        {
            return problem!;
        }

        await service.RemoveDeviceAsync(caller, subscriptionId, httpContext.RequestAborted);
        return Results.NoContent();
    }

    private static AccountNotificationPreferencesResponse ToAccountResponse(AccountNotificationPreferencesView p) =>
        new(p.InquiryRepliesPush, p.ReviewRequestsPush, p.Version.ToString(CultureInfo.InvariantCulture));

    private static async Task<IResult> VapidPublicKeyAsync(HttpContext httpContext, VapidKeySource keys) =>
        await keys.GetAsync(httpContext.RequestAborted) is { } pair
            ? Results.Ok(new VapidPublicKeyResponse(pair.PublicKey))
            : throw new DomainRuleViolationException(ViolationKind.NotFound, "push.unavailable", "Push is not set up in this environment yet.");

    private static PushSubscriptionResponse ToResponse(PushSubscriptionView s) => new(s.Id, s.DeviceLabel, s.CreatedAt, s.LastSuccessAt);

    private static NotificationPreferencesResponse ToResponse(NotificationPreferencesView p) =>
        new(
            [.. p.Groups.Select(g => new NotificationGroupPreferenceDto(g.Group, new NotificationChannelsDto(g.Inbox, g.Push)))],
            ToDto(p.Reminders),
            p.Quiet is { } quiet ? ToDto(quiet) : null,
            ToDto(p.StudioQuiet),
            ToDto(p.StudioReminders),
            p.TimeZone,
            p.Version.ToString(CultureInfo.InvariantCulture));

    private static NotificationSettingsResponse ToResponse(NotificationSettingsView s) =>
        new(
            ToDto(s.Quiet),
            new ReminderTimingDto(
                new ClassTomorrowTimingDto(s.Reminders.ClassTomorrowEnabled, Format(s.Reminders.ClassTomorrowSendAt)),
                new ClassSoonTimingDto(s.Reminders.ClassSoonEnabled, s.Reminders.ClassSoonHoursBefore),
                new PassEndingTimingDto(s.Reminders.PassEndingEnabled, s.Reminders.PassEndingDaysBefore),
                new EntriesLowTimingDto(s.Reminders.EntriesLowEnabled, s.Reminders.EntriesLowLeft)),
            s.TimeZone,
            s.Version.ToString(CultureInfo.InvariantCulture));

    private static ReminderSwitchesDto ToDto(ReminderSet r) => new(r.ClassTomorrow, r.ClassSoon, r.PassEnding, r.EntriesLow);

    private static QuietHoursDto ToDto(QuietWindow q) => new(Format(q.Starts), Format(q.Ends));

    private static string Format(TimeOnly time) => time.ToString("HH:mm", CultureInfo.InvariantCulture);

    private static QuietWindow Window(QuietHoursDto q) =>
        new(Time(q.StartsLocal ?? throw Required("quietHours.startsLocal"), "quietHours.startsLocal"),
            Time(q.EndsLocal ?? throw Required("quietHours.endsLocal"), "quietHours.endsLocal"));

    private static TimeOnly Time(string value, string field) =>
        TimeOnly.TryParseExact(value, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var time)
            ? time
            : throw new DomainRuleViolationException(ViolationKind.Validation, $"{field}.invalid", "Use HH:MM, e.g. 22:00.", field);

    private static DomainRuleViolationException Required(string field) =>
        new(ViolationKind.Validation, $"{field}.required", "This field is required.", field);
}
