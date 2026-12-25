using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.BuildingBlocks.Tenancy;
using ProMarket.Platform.Modules.Audit;
using ProMarket.Platform.Modules.Marketplace.Domain;
using ProMarket.Platform.Modules.Media;

namespace ProMarket.Platform.Modules.Marketplace.Application;

/// <summary>A finished photo, ready to be sent in a message (`mediaIds`).</summary>
public sealed record InquiryPhotoView(Guid MediaId, Guid OrganizationId, int Width, int Height);

/// <summary>
/// Photos in an inquiry's chat (task INQ-2, docs/56 section 1.2). Both sides use the media pipeline of docs/33 section 6:
/// an upload ticket (a presigned POST capped at 8 MB, JPEG, PNG or WebP declared), the file straight to storage, then
/// finalize, where the API reads the bytes back, checks their magic bytes, and re-encodes them to WebP at two sizes,
/// which drops EXIF, location and anything else the file carried. The photo is a media object with purpose
/// `inquiry_photo`, owned by the inquiry, inside the business's tenant; it is attached by sending a message with its
/// id (<see cref="IInquiryService"/>), once. Only the inquiry's customer and the business read the messages that
/// point at it, and its URLs are signed and short-lived.
/// </summary>
public interface IInquiryPhotoService
{
    Task<UploadTicketView> StartAsCustomerAsync(AccountSnapshot customer, Guid inquiryId, string? contentType, int? bytes, CancellationToken cancellationToken);

    Task<InquiryPhotoView> FinalizeAsCustomerAsync(AccountSnapshot customer, string correlationId, Guid inquiryId, Guid mediaId, CancellationToken cancellationToken);

    Task<UploadTicketView> StartForBusinessAsync(TenantContext tenant, Guid inquiryId, string? contentType, int? bytes, CancellationToken cancellationToken);

    Task<InquiryPhotoView> FinalizeForBusinessAsync(TenantContext tenant, Guid inquiryId, Guid mediaId, CancellationToken cancellationToken);
}

public sealed class InquiryPhotoService(IDataSourceProvider dataSources, IMediaStore store, TimeProvider clock, InquiryPhotoLimits? limits = null) : IInquiryPhotoService
{
    private static readonly TimeSpan UploadLifetime = TimeSpan.FromMinutes(10);
    private readonly InquiryPhotoLimits limits = limits ?? InquiryPhotoLimits.Default;

    public async Task<UploadTicketView> StartAsCustomerAsync(AccountSnapshot customer, Guid inquiryId, string? contentType, int? bytes, CancellationToken cancellationToken)
    {
        RequireStore();
        CheckFile(contentType, bytes);
        var organizationId = await OrganizationOfMineAsync(customer.UserAccountId, inquiryId, cancellationToken);
        return await StartAsync(organizationId, customer.UserAccountId, inquiryId, customer.UserAccountId, customerAccountId: customer.UserAccountId, contentType!, bytes!.Value, cancellationToken);
    }

    public async Task<InquiryPhotoView> FinalizeAsCustomerAsync(AccountSnapshot customer, string correlationId, Guid inquiryId, Guid mediaId, CancellationToken cancellationToken)
    {
        RequireStore();
        var organizationId = await OrganizationOfMineAsync(customer.UserAccountId, inquiryId, cancellationToken);
        return await FinalizeAsync(organizationId, customer.UserAccountId, inquiryId, mediaId, customer.UserAccountId, correlationId, cancellationToken);
    }

    public async Task<UploadTicketView> StartForBusinessAsync(TenantContext tenant, Guid inquiryId, string? contentType, int? bytes, CancellationToken cancellationToken)
    {
        RequireManager(tenant);
        RequireStore();
        CheckFile(contentType, bytes);
        return await StartAsync(tenant.OrganizationId, tenant.UserAccountId, inquiryId, tenant.MembershipId, customerAccountId: null, contentType!, bytes!.Value, cancellationToken);
    }

    public async Task<InquiryPhotoView> FinalizeForBusinessAsync(TenantContext tenant, Guid inquiryId, Guid mediaId, CancellationToken cancellationToken)
    {
        RequireManager(tenant);
        RequireStore();
        return await FinalizeAsync(tenant.OrganizationId, tenant.UserAccountId, inquiryId, mediaId, tenant.MembershipId, tenant.CorrelationId, cancellationToken);
    }

    /// <summary>
    /// A ticket for one photo. The inquiry must take messages, the side must have room under the per-inquiry cap
    /// (uploads not finished or not sent count too), and the uploader under the hourly upload rate of docs/33.
    /// </summary>
    private async Task<UploadTicketView> StartAsync(
        Guid organizationId, Guid accountId, Guid inquiryId, Guid createdBy, Guid? customerAccountId, string contentType, int bytes, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, accountId, organizationId, cancellationToken);
        var inquiryCustomer = await LockInquiryAsync(unitOfWork, organizationId, inquiryId, customerAccountId, cancellationToken);

        await using (var count = unitOfWork.Command(
            """
            SELECT count(*) FROM media.media_objects
            WHERE organization_id = $1 AND purpose = 'inquiry_photo' AND owner_id = $2 AND status IN ('pending', 'ready')
              AND ((created_by = $3) = $4)
            """,
            organizationId, inquiryId, inquiryCustomer ?? Guid.Empty, customerAccountId is not null))
        {
            if ((long)(await count.ExecuteScalarAsync(cancellationToken))! >= limits.PerInquiryPerSide)
            {
                throw new DomainRuleViolationException(
                    ViolationKind.Validation, "inquiry.too_many_photos", $"An inquiry takes at most {limits.PerInquiryPerSide} photos from each side.", "file");
            }
        }

        await using (var rate = unitOfWork.Command(
            "SELECT count(*), min(created_at) FROM media.media_objects WHERE organization_id = $1 AND created_by = $2 AND created_at > now() - interval '1 hour'",
            organizationId, createdBy))
        await using (var reader = await rate.ExecuteReaderAsync(cancellationToken))
        {
            await reader.ReadAsync(cancellationToken);
            if (reader.GetInt64(0) >= MediaService.UploadsPerHour)
            {
                var retryAfter = reader.GetFieldValue<DateTimeOffset>(1).AddHours(1) - DateTimeOffset.UtcNow;
                throw new DomainRuleViolationException(ViolationKind.TooManyRequests, "rate_limited", "Too many uploads. Try again later.")
                {
                    RetryAfter = retryAfter > TimeSpan.Zero ? retryAfter : TimeSpan.FromSeconds(1)
                };
            }
        }

        var id = Guid.CreateVersion7();
        await using (var insert = unitOfWork.Command(
            """
            INSERT INTO media.media_objects (organization_id, id, purpose, owner_id, status, content_type, declared_bytes, created_by, created_at, updated_at)
            VALUES ($1, $2, 'inquiry_photo', $3, 'pending', $4, $5, $6, now(), now())
            """,
            organizationId, id, inquiryId, contentType, bytes, createdBy))
        {
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }

        await unitOfWork.CommitAsync(cancellationToken);
        return new UploadTicketView(
            id,
            store.PresignPost(MediaKeys.Incoming(organizationId, id), contentType, MediaService.MaxUploadBytes, UploadLifetime),
            MediaService.MaxUploadBytes,
            contentType,
            clock.GetUtcNow().Add(UploadLifetime));
    }

    private async Task<InquiryPhotoView> FinalizeAsync(
        Guid organizationId, Guid accountId, Guid inquiryId, Guid mediaId, Guid createdBy, string correlationId, CancellationToken cancellationToken)
    {
        await using (var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, accountId, organizationId, cancellationToken))
        {
            await PendingAsync(unitOfWork, organizationId, inquiryId, mediaId, createdBy, cancellationToken);
        }

        var incoming = MediaKeys.Incoming(organizationId, mediaId);
        var original = await store.ReadAsync(incoming, MediaService.MaxUploadBytes, cancellationToken)
            ?? throw new DomainRuleViolationException(ViolationKind.Conflict, "media.not_uploaded", "The file was not uploaded, or it is over 8 MB.");
        var image = original.Length == 0 ? null : ImageProcessor.Process(original);
        if (image is null)
        {
            await RejectAsync(organizationId, accountId, mediaId, cancellationToken);
            await store.DeleteAsync([incoming], cancellationToken);
            throw original.Length == 0
                ? new DomainRuleViolationException(ViolationKind.Validation, "media.empty", "The file is empty. Choose a picture.", "file")
                : new DomainRuleViolationException(ViolationKind.Validation, "media.not_an_image", "This file is not a picture we can use.", "file");
        }

        await store.WriteAsync(MediaKeys.Large(organizationId, mediaId), image.Large, "image/webp", cancellationToken);
        await store.WriteAsync(MediaKeys.Small(organizationId, mediaId), image.Small, "image/webp", cancellationToken);
        await store.DeleteAsync([incoming], cancellationToken);

        await using (var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, accountId, organizationId, cancellationToken))
        {
            // Once only, under the row's lock (two finalizes at once write the same objects; the loser stops here).
            await PendingAsync(unitOfWork, organizationId, inquiryId, mediaId, createdBy, cancellationToken);
            await using (var ready = unitOfWork.Command(
                "UPDATE media.media_objects SET status = 'ready', width = $3, height = $4, bytes = $5, updated_at = now() WHERE organization_id = $1 AND id = $2",
                organizationId, mediaId, image.Width, image.Height, image.Large.Length))
            {
                await ready.ExecuteNonQueryAsync(cancellationToken);
            }

            await AuditWriter.WriteAsync(
                unitOfWork,
                new AuditEvent(organizationId, "user", accountId, "media.uploaded", "media", mediaId, correlationId, new { purpose = MediaService.InquiryPhoto, ownerId = inquiryId }),
                cancellationToken);
            await unitOfWork.CommitAsync(cancellationToken);
        }

        return new InquiryPhotoView(mediaId, organizationId, image.Width, image.Height);
    }

    /// <summary>The upload's row, locked: this inquiry's photo, by this uploader, not finished yet.</summary>
    private static async Task PendingAsync(UnitOfWork unitOfWork, Guid organizationId, Guid inquiryId, Guid mediaId, Guid createdBy, CancellationToken cancellationToken)
    {
        await using var read = unitOfWork.Command(
            "SELECT status FROM media.media_objects WHERE organization_id = $1 AND id = $2 AND purpose = 'inquiry_photo' AND owner_id = $3 AND created_by = $4 FOR UPDATE",
            organizationId, mediaId, inquiryId, createdBy);
        var status = await read.ExecuteScalarAsync(cancellationToken) as string
            ?? throw new DomainRuleViolationException(ViolationKind.NotFound, "media.not_found", "Upload not found.");
        if (status != "pending")
        {
            throw new DomainRuleViolationException(ViolationKind.Conflict, "media.not_pending", "This upload was already finished.");
        }
    }

    private async Task RejectAsync(Guid organizationId, Guid accountId, Guid mediaId, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, accountId, organizationId, cancellationToken);
        await using (var command = unitOfWork.Command(
            "UPDATE media.media_objects SET status = 'rejected', updated_at = now() WHERE organization_id = $1 AND id = $2",
            organizationId, mediaId))
        {
            await command.ExecuteNonQueryAsync(cancellationToken);
        }

        await unitOfWork.CommitAsync(cancellationToken);
    }

    /// <summary>
    /// The inquiry, locked; for the customer only their own (<paramref name="customerAccountId"/>). It must take
    /// messages. Returns the inquiry's customer account (null after the account was deleted).
    /// </summary>
    private static async Task<Guid?> LockInquiryAsync(UnitOfWork unitOfWork, Guid organizationId, Guid inquiryId, Guid? customerAccountId, CancellationToken cancellationToken)
    {
        await using var command = unitOfWork.Command(
            """
            SELECT status, customer_account_id FROM marketplace.inquiries
            WHERE organization_id = $1 AND id = $2 AND ($3::uuid IS NULL OR customer_account_id = $3)
            FOR UPDATE
            """,
            organizationId, inquiryId, customerAccountId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
        {
            throw new DomainRuleViolationException(ViolationKind.NotFound, "inquiry.not_found", "There is no such inquiry.");
        }

        if (!InquiryRules.AcceptsMessages(reader.GetString(0)))
        {
            throw new DomainRuleViolationException(ViolationKind.Conflict, "inquiry.closed", "This inquiry is closed.");
        }

        return reader.IsDBNull(1) ? null : reader.GetGuid(1);
    }

    private async Task<Guid> OrganizationOfMineAsync(Guid accountId, Guid inquiryId, CancellationToken cancellationToken)
    {
        await using var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Application, accountId, null, cancellationToken);
        await using var command = unitOfWork.Command(
            "SELECT organization_id FROM marketplace.inquiries WHERE id = $1 AND customer_account_id = $2",
            inquiryId, accountId);
        return await command.ExecuteScalarAsync(cancellationToken) as Guid?
            ?? throw new DomainRuleViolationException(ViolationKind.NotFound, "inquiry.not_found", "There is no such inquiry.");
    }

    private void RequireStore()
    {
        if (!store.Available)
        {
            throw new DomainRuleViolationException(ViolationKind.ServiceUnavailable, "media.unavailable", "Pictures are not available here.");
        }
    }

    private static void CheckFile(string? contentType, int? bytes)
    {
        if (contentType is null || !MediaService.AcceptedContentTypes.Contains(contentType))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "media.type", "Upload a JPEG, PNG or WebP picture.", "contentType");
        }

        if (bytes is not > 0)
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "media.empty", "The file is empty. Choose a picture.", "file");
        }

        if (bytes > MediaService.MaxUploadBytes)
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "media.too_large", "A picture is at most 8 MB.", "bytes");
        }
    }

    private static void RequireManager(TenantContext tenant)
    {
        if (!tenant.Has(Permissions.InquiriesManage))
        {
            throw new DomainRuleViolationException(ViolationKind.Forbidden, "permission.denied", "You can't read the business's inquiries.");
        }
    }
}
