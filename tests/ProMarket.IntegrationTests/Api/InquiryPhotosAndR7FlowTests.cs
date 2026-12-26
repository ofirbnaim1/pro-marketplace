using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;
using Microsoft.IdentityModel.Tokens;
using ProMarket.Api.DependencyInjection;
using ProMarket.IntegrationTests.DatabaseMigrator;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Identity.Application;
using ProMarket.Platform.Modules.Marketplace.Application;
using ProMarket.Platform.Modules.Media;
using ProMarket.Platform.Modules.Privacy.Application;
using SkiaSharp;
using Xunit;

namespace ProMarket.IntegrationTests.Api;

/// <summary>
/// Task INQ-2 through the real API host and a migrated PostgreSQL 18: photos in an inquiry's chat from both sides (the
/// media pipeline, one send of several photos, isolation between customers and businesses, export, erasure and the
/// removal of unsent photos) and rule R-7 (the daily run pauses a business after three unanswered inquiries; the owner's
/// resume and an answer lift it). Fictional businesses and people only.
/// </summary>
public sealed class InquiryPhotosAndR7FlowTests(PostgresFixture postgres) : IClassFixture<PostgresFixture>, IDisposable
{
    private const string CustomerIssuer = "https://cognito-idp.eu-central-1.amazonaws.com/eu-central-1_Customers";
    private const string AirConditioning = "00000000-0000-7000-8000-00000000c001";
    private const string Raanana = "00000000-0000-7000-8000-00000000d001";
    private const string Herzliya = "00000000-0000-7000-8000-00000000d004";

    private readonly RSA rsa = RSA.Create(2048);
    private readonly InMemoryMediaStore store = new();

    public void Dispose() => rsa.Dispose();

    [Fact]
    public async Task BothSides_SendPhotos_ThatOnlyTheyCanReach_AndThatFollowExportErasureAndRetention()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (business, businessId, slug) = await PublishedBusinessAsync(db, client, "owner", "מיזוג השרון");
        await JoinByInvitationAsync(client, business, "owner", "dana", "staff");
        var (otherBusiness, _, otherSlug) = await PublishedBusinessAsync(db, client, "rami", "צנרת הרצליה");
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Token("noa"));
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Token("tal"));
        var created = await SendAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Token("noa"), Draft(slug), HttpStatusCode.Created);
        var id = created.GetProperty("id").GetString()!;
        created.GetProperty("maxPhotosPerMessage").GetInt32().Should().Be(5);
        var mine = $"/api/v1/me/inquiries/{id}";

        // 1. The customer uploads two photos (a ticket, the file, finalize) and sends them with a line of text.
        var first = await UploadAsync(client, $"{mine}/photos", Token("noa"), businessId, Png(2400, 1800));
        first.GetProperty("url").GetString().Should().StartWith("https://media.test/media/");
        first.GetProperty("width").GetInt32().Should().Be(1600, "re-encoded at the large side");
        var firstId = first.GetProperty("mediaId").GetGuid();
        store.Keys.Should().Contain(MediaKeys.Large(businessId, firstId)).And.NotContain(MediaKeys.Incoming(businessId, firstId));
        var large = (await store.ReadAsync(MediaKeys.Large(businessId, firstId), int.MaxValue, CancellationToken.None))!;
        System.Text.Encoding.ASCII.GetString(large, 8, 4).Should().Be("WEBP", "every photo is written again as WebP, without the original's metadata");
        var secondId = (await UploadAsync(client, $"{mine}/photos", Token("noa"), businessId, Png(600, 600))).GetProperty("mediaId").GetGuid();

        var sent = await SendAsync(client, HttpMethod.Post, $"{mine}/messages", Token("noa"), new { body = "ככה זה נראה", mediaIds = new[] { firstId, secondId } }, HttpStatusCode.Created);
        sent.GetProperty("body").GetString().Should().Be("ככה זה נראה");
        sent.GetProperty("photoUrl").GetString().Should().Contain(secondId.ToString());
        sent.GetProperty("photoThumbnailUrl").GetString().Should().EndWith("small.webp");
        await ProblemAsync(client, HttpMethod.Post, $"{mine}/messages", Token("noa"), new { mediaIds = new[] { firstId } }, HttpStatusCode.BadRequest, "message.photo_invalid");
        await ProblemAsync(client, HttpMethod.Post, $"{mine}/messages", Token("noa"), new { mediaIds = Enumerable.Range(0, 6).Select(_ => Guid.CreateVersion7()).ToArray() }, HttpStatusCode.BadRequest, "message.too_many_photos");

        // 2. The business reads them, and answers with its own photo.
        var seen = await SendAsync(client, HttpMethod.Get, $"{business}/inquiries/{id}", Token("dana"));
        var messages = seen.GetProperty("messages").EnumerateArray().ToList();
        messages.Should().HaveCount(3);
        messages[1].GetProperty("body").ValueKind.Should().Be(JsonValueKind.Null);
        messages[1].GetProperty("photoUrl").GetString().Should().Contain(firstId.ToString());
        messages[2].GetProperty("photoUrl").GetString().Should().Contain(secondId.ToString());
        var reply = await UploadAsync(client, $"{business}/inquiries/{id}/photos", Token("dana"), businessId, Png(800, 600));
        var replyId = reply.GetProperty("mediaId").GetGuid();
        await ProblemAsync(client, HttpMethod.Post, $"{business}/inquiries/{id}/messages", Token("owner"), new { mediaIds = new[] { replyId } }, HttpStatusCode.BadRequest, "message.photo_invalid");
        await SendAsync(client, HttpMethod.Post, $"{business}/inquiries/{id}/messages", Token("dana"), new { mediaIds = new[] { replyId } }, HttpStatusCode.Created);
        var customerView = await SendAsync(client, HttpMethod.Get, mine, Token("noa"));
        customerView.GetProperty("messages")[3].GetProperty("author").GetString().Should().Be("business");
        customerView.GetProperty("messages")[3].GetProperty("photoUrl").GetString().Should().Contain(replyId.ToString());
        (await SendAsync(client, HttpMethod.Get, "/api/v1/me/inquiries", Token("noa"))).GetProperty("items")[0].GetProperty("preview").GetString().Should().Be("תמונה");

        // 3. No one else reaches the inquiry's photos: another customer, another business, a forged id, a bad file.
        await ProblemAsync(client, HttpMethod.Post, $"{mine}/photos", Token("tal"), new { contentType = "image/png", bytes = 100 }, HttpStatusCode.NotFound, "inquiry.not_found");
        await ProblemAsync(client, HttpMethod.Post, $"{mine}/photos/{firstId}/finalize", Token("tal"), null, HttpStatusCode.NotFound, "inquiry.not_found");
        await ProblemAsync(client, HttpMethod.Post, $"{otherBusiness}/inquiries/{id}/photos", Token("rami"), new { contentType = "image/png", bytes = 100 }, HttpStatusCode.NotFound, "inquiry.not_found");
        var talInquiry = (await SendAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Token("tal"), Draft(otherSlug), HttpStatusCode.Created)).GetProperty("id").GetString()!;
        await ProblemAsync(client, HttpMethod.Post, $"/api/v1/me/inquiries/{talInquiry}/messages", Token("tal"), new { mediaIds = new[] { firstId } }, HttpStatusCode.BadRequest, "message.photo_invalid");
        await ProblemAsync(client, HttpMethod.Post, $"{mine}/photos", Token("noa"), new { contentType = "image/gif", bytes = 100 }, HttpStatusCode.BadRequest, "media.type");
        var bogus = (await SendAsync(client, HttpMethod.Post, $"{mine}/photos", Token("noa"), new { contentType = "image/png", bytes = 40 }, HttpStatusCode.Created)).GetProperty("mediaId").GetGuid();
        store.Upload(MediaKeys.Incoming(businessId, bogus), "<script>alert(1)</script> not a png at all"u8.ToArray());
        await ProblemAsync(client, HttpMethod.Post, $"{mine}/photos/{bogus}/finalize", Token("noa"), null, HttpStatusCode.BadRequest, "media.not_an_image");
        (await RawAsync(client, HttpMethod.Post, "/api/v1/organizations/" + businessId + "/media/uploads", Token("owner"), new { purpose = "inquiry_photo", ownerId = id, contentType = "image/png", bytes = 100 }))
            .StatusCode.Should().Be(HttpStatusCode.BadRequest, "chat photos go through the inquiry routes only");

        // 4. Exports carry signed links to the chat's photos.
        var customerExport = await SendAsync(client, HttpMethod.Get, "/api/v1/me/export", Token("noa"));
        var exported = customerExport.GetProperty("inquiries").EnumerateArray().Single(i => i.GetProperty("id").GetString() == id).GetProperty("messages");
        exported.EnumerateArray().Count(m => m.TryGetProperty("pictureUrl", out var u) && u.ValueKind == JsonValueKind.String).Should().Be(3);
        var businessExport = await SendAsync(client, HttpMethod.Get, $"{business}/business/export", Token("owner"));
        businessExport.GetProperty("inquiries")[0].GetProperty("messages").EnumerateArray().Count(m => m.TryGetProperty("pictureUrl", out var u) && u.ValueKind == JsonValueKind.String).Should().Be(3);

        // 5. A photo uploaded and never sent is released by the daily run a day later.
        var unsent = (await UploadAsync(client, $"{mine}/photos", Token("noa"), businessId, Png(300, 300))).GetProperty("mediaId").GetGuid();
        await db.AsMasterAsync("UPDATE media.media_objects SET created_at = now() - interval '2 days' WHERE id = $1", unsent);
        var retention = await new PrivacyRetentionJob(db, TimeProvider.System, PrivacyRetentionPolicy.Default).RunAsync(CancellationToken.None);
        retention.UnsentPhotosReleased.Should().Be(1);
        (await db.AsMasterAsync("SELECT status FROM media.media_objects WHERE id = $1", unsent)).Should().Be("deleted");
        (await db.AsMasterAsync("SELECT status FROM media.media_objects WHERE id = $1", firstId)).Should().Be("ready", "sent photos stay");

        // 6. Erasure: the customer's photos go (rows and files); the business's own photo stays.
        var pending = (await SendAsync(client, HttpMethod.Post, $"{mine}/photos", Token("noa"), new { contentType = "image/png", bytes = 100 }, HttpStatusCode.Created)).GetProperty("mediaId").GetGuid();
        await SendAsync(client, HttpMethod.Delete, "/api/v1/me", Token("noa"), new { confirmEmail = "noa@example.com" }, HttpStatusCode.NoContent);
        (await db.AsMasterAsync("SELECT string_agg(status, ',' ORDER BY id) FROM media.media_objects WHERE id = ANY($1)", new[] { firstId, secondId, pending }))
            .Should().Be("deleted,deleted,deleted");
        store.Keys.Should().NotContain(MediaKeys.Large(businessId, firstId)).And.NotContain(MediaKeys.Small(businessId, secondId));
        (await db.AsMasterAsync("SELECT status FROM media.media_objects WHERE id = $1", replyId)).Should().Be("ready");
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.inquiry_messages WHERE media_id IS NOT NULL AND organization_id = $1", businessId)).Should().Be(1L);
    }

    [Fact]
    public async Task ThreeUnansweredInquiries_PauseTheBusiness_UntilTheOwnerResumesOrAnswers()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (business, businessId, slug) = await PublishedBusinessAsync(db, client, "owner", "מיזוג השרון");
        await JoinByInvitationAsync(client, business, "owner", "dana", "staff");
        var ids = new List<string>();
        foreach (var (customer, count) in new[] { ("noa", 2), ("tal", 1) })
        {
            await SendAsync(client, HttpMethod.Post, "/api/v1/session", Token(customer));
            for (var i = 0; i < count; i++)
            {
                ids.Add((await SendAsync(client, HttpMethod.Post, "/api/v1/me/inquiries", Token(customer), Draft(slug), HttpStatusCode.Created)).GetProperty("id").GetString()!);
            }
        }

        // Inside their 24 hours the inquiries do not count yet.
        (await UnansweredInquiries.PauseDueAsync(db, TimeProvider.System, CancellationToken.None)).Should().Be(0);

        // A day and a half later, all three unanswered: paused, out of the directory, the owner told, audited.
        await db.AsMasterAsync("UPDATE marketplace.inquiries SET created_at = created_at - interval '36 hours' WHERE organization_id = $1", businessId);
        (await UnansweredInquiries.PauseDueAsync(db, TimeProvider.System, CancellationToken.None)).Should().Be(1);
        (await UnansweredInquiries.PauseDueAsync(db, TimeProvider.System, CancellationToken.None)).Should().Be(0, "running twice changes nothing");
        var page = await SendAsync(client, HttpMethod.Get, $"{business}/business/page", Token("owner"));
        page.GetProperty("listing").GetProperty("listed").GetBoolean().Should().BeFalse();
        page.GetProperty("listing").GetProperty("missing").EnumerateArray().Select(m => m.GetString()).Should().Equal("paused");
        page.GetProperty("pausedAt").ValueKind.Should().Be(JsonValueKind.String);
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.directory_entries WHERE organization_id = $1", businessId)).Should().Be(0L);
        (await RawAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{slug}", null)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await db.AsMasterAsync(
            "SELECT count(*) FROM notifications.inbox_items i JOIN people.people p ON p.organization_id = i.organization_id AND p.id = i.person_id JOIN organizations.memberships m ON m.id = p.membership_id WHERE i.organization_id = $1 AND i.kind = 'business.paused' AND m.role = 'owner'",
            businessId)).Should().Be(1L, "the owner, not the staff");
        (await db.AsMasterAsync("SELECT count(*) FROM notifications.inbox_items WHERE organization_id = $1 AND kind = 'business.paused'", businessId)).Should().Be(1L);
        var audit = (string)(await db.AsMasterAsync("SELECT data::text FROM audit.audit_events WHERE organization_id = $1 AND action = 'business.paused'", businessId))!;
        audit.Should().Contain("R-7").And.Contain(ids[0]);

        // The owner resumes: listed again, and the same three never pause it again.
        await ProblemAsync(client, HttpMethod.Post, $"{business}/business/resume", Token("dana"), null, HttpStatusCode.Forbidden, null);
        var resumed = await SendAsync(client, HttpMethod.Post, $"{business}/business/resume", Token("owner"));
        resumed.GetProperty("listing").GetProperty("listed").GetBoolean().Should().BeTrue();
        resumed.GetProperty("pausedAt").ValueKind.Should().Be(JsonValueKind.Null);
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.directory_entries WHERE organization_id = $1", businessId)).Should().Be(1L);
        (await UnansweredInquiries.PauseDueAsync(db, TimeProvider.System, CancellationToken.None)).Should().Be(0);
        (await db.AsMasterAsync("SELECT data->>'by' FROM audit.audit_events WHERE organization_id = $1 AND action = 'business.resumed'", businessId)).Should().Be("owner");

        // Paused again (the count restarted before these inquiries, for the test); answering any inquiry lifts it.
        await db.AsMasterAsync("UPDATE marketplace.businesses SET unanswered_counted_from = NULL WHERE organization_id = $1", businessId);
        (await UnansweredInquiries.PauseDueAsync(db, TimeProvider.System, CancellationToken.None)).Should().Be(1);
        await SendAsync(client, HttpMethod.Post, $"{business}/inquiries/{ids[1]}/messages", Token("dana"), new { body = "סליחה על העיכוב, אפשר מחר?" }, HttpStatusCode.Created);
        var after = await SendAsync(client, HttpMethod.Get, $"{business}/business/page", Token("owner"));
        after.GetProperty("listing").GetProperty("listed").GetBoolean().Should().BeTrue();
        (await db.AsMasterAsync("SELECT string_agg(data->>'by', ',' ORDER BY occurred_at) FROM audit.audit_events WHERE organization_id = $1 AND action = 'business.resumed'", businessId))
            .Should().Be("owner,reply");
        (await SendAsync(client, HttpMethod.Get, $"/api/v1/public/businesses/{slug}", Token("noa"))).GetProperty("slug").GetString().Should().Be(slug);
    }

    private async Task<JsonElement> UploadAsync(HttpClient client, string path, string token, Guid organizationId, byte[] file)
    {
        var ticket = await SendAsync(client, HttpMethod.Post, path, token, new { contentType = "image/png", bytes = file.Length }, HttpStatusCode.Created);
        var id = ticket.GetProperty("mediaId").GetGuid();
        ticket.GetProperty("uploadForm").GetProperty("fields").GetProperty("key").GetString().Should().Be(MediaKeys.Incoming(organizationId, id));
        store.Upload(MediaKeys.Incoming(organizationId, id), file);
        return await SendAsync(client, HttpMethod.Post, $"{path}/{id}/finalize", token);
    }

    private static byte[] Png(int width, int height)
    {
        using var bitmap = new SKBitmap(width, height);
        using (var canvas = new SKCanvas(bitmap))
        {
            canvas.Clear(new SKColor(0x3d, 0x3a, 0x8c));
        }

        using var image = SKImage.FromBitmap(bitmap);
        using var data = image.Encode(SKEncodedImageFormat.Png, 100);
        return data.ToArray();
    }

    private static object Draft(string slug) => new
    {
        businessSlug = slug,
        tradeId = AirConditioning,
        cityId = Raanana,
        description = "המזגן בסלון מטפטף מים כבר יומיים",
        urgency = "this_week",
        preferredTime = "בוקר",
        neighbourhood = "מרכז העיר"
    };

    private async Task<(string Path, Guid Id, string Slug)> PublishedBusinessAsync(MigratedDatabase db, HttpClient client, string owner, string displayName)
    {
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Token(owner));
        var created = await SendAsync(client, HttpMethod.Post, "/api/v1/organizations", Token(owner), new { displayName, slug = $"biz-{Guid.NewGuid():N}"[..20] }, HttpStatusCode.Created);
        var id = created.GetProperty("id").GetGuid();
        var business = $"/api/v1/organizations/{id}";
        await SendAsync(client, HttpMethod.Put, $"{business}/business/page", Token(owner), new { about = "מתקינים ומתקנים מזגנים" });
        await SendAsync(client, HttpMethod.Put, $"{business}/business/trades", Token(owner), new { tradeIds = new[] { AirConditioning } });
        await SendAsync(client, HttpMethod.Put, $"{business}/business/cities", Token(owner), new { cityIds = new[] { Raanana } });
        await db.AsMasterAsync("UPDATE marketplace.businesses SET verification_status = 'approved' WHERE organization_id = $1", id);
        var picture = Guid.CreateVersion7();
        await db.AsMasterAsync(
            "INSERT INTO media.media_objects (organization_id, id, purpose, owner_id, status, content_type, declared_bytes, created_by, created_at, updated_at) VALUES ($1, $2, 'business_picture', $1, 'ready', 'image/webp', 100, $1, now(), now())",
            id,
            picture);
        await db.AsMasterAsync("INSERT INTO marketplace.business_pictures (organization_id, media_id, position) VALUES ($1, $2, 0)", id, picture);
        await SendAsync(client, HttpMethod.Put, $"{business}/business/cities", Token(owner), new { cityIds = new[] { Raanana, Herzliya } });
        var page = await SendAsync(client, HttpMethod.Put, $"{business}/business/cities", Token(owner), new { cityIds = new[] { Raanana } });
        page.GetProperty("listing").GetProperty("listed").GetBoolean().Should().BeTrue();
        return (business, id, page.GetProperty("slug").GetString()!);
    }

    private async Task JoinByInvitationAsync(HttpClient client, string business, string owner, string subject, string role)
    {
        var invitation = await SendAsync(client, HttpMethod.Post, $"{business}/invitations", Token(owner), new { email = $"{subject}@example.com", role }, HttpStatusCode.Created);
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Token(subject));
        await SendAsync(client, HttpMethod.Post, "/api/v1/invitations/accept", Token(subject), new { token = invitation.GetProperty("link").GetString()!.Split('#')[^1] });
    }

    private WebApplicationFactory<Program> Factory(MigratedDatabase db)
    {
        var key = new RsaSecurityKey(rsa) { KeyId = "test-key" };
        return new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseSetting("DATABASE_APP_CONNECTION_STRING", db.ConnectionString(DatabaseRole.Application));
            builder.UseSetting("DATABASE_PLATFORM_CONNECTION_STRING", db.ConnectionString(DatabaseRole.Platform));
            builder.UseSetting("COGNITO_CLIENT_IDS", "customer-client");
            builder.UseSetting("COGNITO_OPERATOR_CLIENT_IDS", "operator-client");
            builder.ConfigureTestServices(services =>
            {
                services.PostConfigure<CognitoOptions>(CognitoAuthentication.CustomerScheme, o => o.Issuer = CustomerIssuer);
                services.PostConfigure<JwtBearerOptions>(CognitoAuthentication.CustomerScheme, o =>
                {
                    o.Authority = null;
                    o.Configuration = new OpenIdConnectConfiguration { Issuer = CustomerIssuer };
                    o.Configuration.SigningKeys.Add(key);
                    o.TokenValidationParameters.ValidIssuer = CustomerIssuer;
                    o.TokenValidationParameters.IssuerSigningKey = key;
                });
                services.AddSingleton<ICognitoUserReader, FakeCognito>();
                services.AddSingleton<ICognitoUserDeleter, NoCognitoDeleter>();
                services.AddSingleton<IMediaStore>(store);
            });
        });
    }

    /// <summary>A customer-pool access token signed in a minute ago (export and erasure ask for a recent sign-in).</summary>
    private string Token(string subject)
    {
        var now = DateTime.UtcNow;
        return new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = CustomerIssuer,
            Subject = new ClaimsIdentity(
            [
                new Claim("sub", subject), new Claim("username", subject), new Claim("token_use", "access"),
                new Claim("client_id", "customer-client"),
                new Claim("auth_time", new DateTimeOffset(now.AddMinutes(-1)).ToUnixTimeSeconds().ToString(CultureInfo.InvariantCulture))
            ]),
            NotBefore = now.AddMinutes(-1),
            IssuedAt = now.AddMinutes(-1),
            Expires = now.AddMinutes(10),
            SigningCredentials = new SigningCredentials(new RsaSecurityKey(rsa) { KeyId = "test-key" }, SecurityAlgorithms.RsaSha256)
        });
    }

    private static async Task ProblemAsync(HttpClient client, HttpMethod method, string path, string token, object? body, HttpStatusCode status, string? code)
    {
        var response = await RawAsync(client, method, path, token, body);
        var text = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(status, $"{method} {path} answered {text}");
        if (code is not null)
        {
            JsonSerializer.Deserialize<JsonElement>(text).GetProperty("code").GetString().Should().Be(code);
        }
    }

    private static async Task<HttpResponseMessage> RawAsync(HttpClient client, HttpMethod method, string path, string? token, object? body = null)
    {
        using var request = new HttpRequestMessage(method, path);
        if (token is not null)
        {
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }

        if (body is not null)
        {
            request.Content = JsonContent.Create(body, body.GetType());
        }

        return await client.SendAsync(request);
    }

    private static async Task<JsonElement> SendAsync(HttpClient client, HttpMethod method, string path, string? token, object? body = null, HttpStatusCode expected = HttpStatusCode.OK)
    {
        var response = await RawAsync(client, method, path, token, body);
        var text = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(expected, $"{method} {path} answered {text}");
        return text.Length == 0 ? default : JsonSerializer.Deserialize<JsonElement>(text);
    }

    private sealed class FakeCognito : ICognitoUserReader
    {
        public Task<CognitoUser> GetAsync(string issuer, string username, CancellationToken cancellationToken) =>
            Task.FromResult(new CognitoUser($"{username}@example.com", true));
    }

    private sealed class NoCognitoDeleter : ICognitoUserDeleter
    {
        public Task DeleteAsync(string issuer, string username, CancellationToken cancellationToken) => Task.CompletedTask;
    }
}
