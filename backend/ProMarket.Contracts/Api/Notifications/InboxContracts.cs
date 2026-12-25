namespace ProMarket.Contracts.Api.Notifications;

/// <summary>`InboxItem`: `Title` and `Body` are the words fixed when the item was written; `Text` is a business announcement's text.</summary>
public sealed record InboxItemResponse(Guid Id, string Kind, DateTimeOffset CreatedAt, DateTimeOffset? ReadAt, string? Text = null, string? Title = null, string? Body = null);

public sealed record InboxPageResponse(IReadOnlyList<InboxItemResponse> Items, int UnreadCount, Guid? NextBefore);
