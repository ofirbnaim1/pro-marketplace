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
using ProMarket.Platform.Modules.Media;
using SkiaSharp;
using Xunit;

namespace ProMarket.IntegrationTests.Api;

/// <summary>
/// The console's page editor (task M-2, console half) through the real API host and PostgreSQL 18: pictures of work
/// uploaded through the Media module (added last, up to 12, never replacing another), their order and captions, their
/// removal with the stored files, the owner's publish switch and rule R-1 following each, and one business never
/// touching another's pictures. Fictional businesses only.
/// </summary>
public sealed class BusinessPageEditorFlowTests(PostgresFixture postgres) : IClassFixture<PostgresFixture>, IDisposable
{
    private const string CustomerIssuer = "https://cognito-idp.eu-central-1.amazonaws.com/eu-central-1_Customers";
    private const string AirConditioning = "00000000-0000-7000-8000-00000000c001";
    private const string Raanana = "00000000-0000-7000-8000-00000000d001";

    private readonly RSA rsa = RSA.Create(2048);
    private readonly InMemoryMediaStore store = new();

    public void Dispose() => rsa.Dispose();

    [Fact]
    public async Task PicturesOfWork_UploadArrangeRemove_AndThePublishSwitch_FollowRuleR1()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (business, businessId) = await BusinessAsync(client, "owner", "מיזוג השרון");
        var (other, otherId) = await BusinessAsync(client, "other", "אינסטלציה ברק");
        await JoinByInvitationAsync(client, business, "owner", "dana", "admin");
        await SendAsync(client, HttpMethod.Put, $"{business}/business/trades", Customer("owner"), new { tradeIds = new[] { AirConditioning } });
        await SendAsync(client, HttpMethod.Put, $"{business}/business/cities", Customer("owner"), new { cityIds = new[] { Raanana } });
        await db.AsMasterAsync("UPDATE marketplace.businesses SET verification_status = 'approved' WHERE organization_id = $1", businessId);

        // 1. A page starts published; without a picture it is not listed.
        var page = await SendAsync(client, HttpMethod.Get, $"{business}/business/page", Customer("owner"));
        page.GetProperty("published").GetBoolean().Should().BeTrue();
        Missing(page).Should().Equal("picture");
        (await SendAsync(client, HttpMethod.Get, $"{business}/business/pictures", Customer("owner"))).GetProperty("maxPictures").GetInt32().Should().Be(12);

        // 2. Only the owner uploads a picture of work, and only for its own business.
        (await RawAsync(client, HttpMethod.Post, $"{business}/media/uploads", Customer("dana"), Ticket(businessId, 100))).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await RawAsync(client, HttpMethod.Post, $"{business}/media/uploads", Customer("owner"), Ticket(otherId, 100))).StatusCode.Should().Be(HttpStatusCode.NotFound);

        // 3. Two uploads: each is added last, and the first lists the business and is the directory's cover.
        var first = await UploadAsync(client, business, businessId, Png(1600, 1200));
        (await SendAsync(client, HttpMethod.Get, $"{business}/business/page", Customer("owner"))).GetProperty("listing").GetProperty("listed").GetBoolean().Should().BeTrue();
        (await db.AsMasterAsync("SELECT cover_media_id FROM marketplace.directory_entries WHERE organization_id = $1", businessId)).Should().Be(first);
        var second = await UploadAsync(client, business, businessId, Png(800, 800));
        var pictures = await SendAsync(client, HttpMethod.Get, $"{business}/business/pictures", Customer("owner"));
        Ids(pictures).Should().Equal(first, second);
        pictures.GetProperty("items")[0].GetProperty("url").GetString().Should().Be($"https://media.test/{MediaKeys.Large(businessId, first)}");
        pictures.GetProperty("items")[0].GetProperty("width").GetInt32().Should().Be(1600);

        // 4. Order and captions: every picture once; the new first one is the cover.
        await ProblemAsync(client, HttpMethod.Put, $"{business}/business/pictures", new { pictures = new[] { new { mediaId = second } } }, "business.pictures_mismatch");
        await ProblemAsync(client, HttpMethod.Put, $"{business}/business/pictures", new { pictures = new object[] { new { mediaId = second, caption = new string('א', 121) }, new { mediaId = first } } }, "picture.caption_too_long");
        var arranged = await SendAsync(client, HttpMethod.Put, $"{business}/business/pictures", Customer("owner"), new { pictures = new object[] { new { mediaId = second, caption = "  מזגן בסלון " }, new { mediaId = first, caption = "" } } });
        Ids(arranged).Should().Equal(second, first);
        arranged.GetProperty("items")[0].GetProperty("caption").GetString().Should().Be("מזגן בסלון");
        arranged.GetProperty("items")[1].GetProperty("caption").ValueKind.Should().Be(JsonValueKind.Null);
        (await db.AsMasterAsync("SELECT cover_media_id FROM marketplace.directory_entries WHERE organization_id = $1", businessId)).Should().Be(second);

        // 5. Another business can neither see nor remove these pictures.
        (await SendAsync(client, HttpMethod.Get, $"{other}/business/pictures", Customer("other"))).GetProperty("items").GetArrayLength().Should().Be(0);
        (await RawAsync(client, HttpMethod.Delete, $"{other}/business/pictures/{first}", Customer("other"))).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await RawAsync(client, HttpMethod.Delete, $"{business}/business/pictures/{first}", Customer("other"))).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await RawAsync(client, HttpMethod.Delete, $"/api/v1/organizations/{businessId}/media?purpose=business_picture&ownerId={businessId}", Customer("owner"))).StatusCode.Should().Be(HttpStatusCode.BadRequest);

        // 6. The owner takes the page offline: not listed, gone from the directory; and back.
        var offline = await SendAsync(client, HttpMethod.Put, $"{business}/business/publication", Customer("owner"), new { published = false });
        offline.GetProperty("published").GetBoolean().Should().BeFalse();
        Missing(offline).Should().Equal("published");
        (await db.AsMasterAsync("SELECT count(*) FROM marketplace.directory_entries WHERE organization_id = $1", businessId)).Should().Be(0L);
        Missing(await SendAsync(client, HttpMethod.Put, $"{business}/business/publication", Customer("owner"), new { published = true })).Should().BeEmpty();
        (await RawAsync(client, HttpMethod.Put, $"{business}/business/publication", Customer("dana"), new { published = false })).StatusCode.Should().Be(HttpStatusCode.Forbidden);

        // 7. Removing both pictures deletes their files and unlists the business.
        await SendAsync(client, HttpMethod.Delete, $"{business}/business/pictures/{first}", Customer("owner"), expected: HttpStatusCode.NoContent);
        store.Keys.Should().NotContain(MediaKeys.Large(businessId, first)).And.Contain(MediaKeys.Large(businessId, second));
        await SendAsync(client, HttpMethod.Delete, $"{business}/business/pictures/{second}", Customer("owner"), expected: HttpStatusCode.NoContent);
        (await RawAsync(client, HttpMethod.Delete, $"{business}/business/pictures/{second}", Customer("owner"))).StatusCode.Should().Be(HttpStatusCode.NotFound);
        Missing(await SendAsync(client, HttpMethod.Get, $"{business}/business/page", Customer("owner"))).Should().Equal("picture");

        // 8. The audit names counts and ids, never a caption.
        var audit = (string)(await db.AsMasterAsync(
            "SELECT string_agg(action || ' ' || data::text, ' | ' ORDER BY occurred_at) FROM audit.audit_events WHERE organization_id = $1 AND action LIKE 'business.%'",
            businessId))!;
        audit.Should().Contain("business.pictures.arranged").And.Contain("business.picture.removed").And.Contain("business.page.unpublished").And.Contain("business.page.published");
        audit.Should().NotContain("מזגן בסלון");
    }

    [Fact]
    public async Task APage_HoldsAtMostTwelvePictures()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (business, businessId) = await BusinessAsync(client, "owner", "מיזוג השרון");
        var file = Png(400, 300);
        for (var i = 0; i < 12; i++)
        {
            await UploadAsync(client, business, businessId, file);
        }

        await ProblemAsync(client, HttpMethod.Post, $"{business}/media/uploads", Ticket(businessId, file.Length), "business.too_many_pictures");
        (await SendAsync(client, HttpMethod.Get, $"{business}/business/pictures", Customer("owner"))).GetProperty("items").GetArrayLength().Should().Be(12);
    }

    private static object Ticket(Guid businessId, int bytes) => new { purpose = "business_picture", ownerId = businessId, contentType = "image/png", bytes };

    private static List<Guid> Ids(JsonElement list) => [.. list.GetProperty("items").EnumerateArray().Select(p => p.GetProperty("mediaId").GetGuid())];

    private static List<string?> Missing(JsonElement page) =>
        [.. page.GetProperty("listing").GetProperty("missing").EnumerateArray().Select(m => m.GetString())];

    private async Task<Guid> UploadAsync(HttpClient client, string business, Guid businessId, byte[] file)
    {
        var ticket = await SendAsync(client, HttpMethod.Post, $"{business}/media/uploads", Customer("owner"), Ticket(businessId, file.Length), HttpStatusCode.Created);
        var id = ticket.GetProperty("mediaId").GetGuid();
        store.Upload(MediaKeys.Incoming(businessId, id), file);
        (await SendAsync(client, HttpMethod.Post, $"{business}/media/uploads/{id}/finalize", Customer("owner"))).GetProperty("purpose").GetString().Should().Be("business_picture");
        return id;
    }

    private async Task ProblemAsync(HttpClient client, HttpMethod method, string path, object body, string code)
    {
        var response = await RawAsync(client, method, path, Customer("owner"), body);
        var text = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(HttpStatusCode.BadRequest, text);
        JsonSerializer.Deserialize<JsonElement>(text).GetProperty("code").GetString().Should().Be(code);
    }

    private static byte[] Png(int width, int height)
    {
        using var bitmap = new SKBitmap(width, height);
        using (var canvas = new SKCanvas(bitmap))
        {
            canvas.Clear(new SKColor(0x1f, 0x2a, 0x5c));
        }

        using var image = SKImage.FromBitmap(bitmap);
        using var data = image.Encode(SKEncodedImageFormat.Png, 100);
        return data.ToArray();
    }

    private async Task<(string Path, Guid Id)> BusinessAsync(HttpClient client, string owner, string displayName)
    {
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer(owner));
        var created = await SendAsync(client, HttpMethod.Post, "/api/v1/organizations", Customer(owner), new { displayName, slug = $"biz-{Guid.NewGuid():N}"[..20] }, HttpStatusCode.Created);
        var id = created.GetProperty("id").GetGuid();
        return ($"/api/v1/organizations/{id}", id);
    }

    private async Task JoinByInvitationAsync(HttpClient client, string business, string owner, string subject, string role)
    {
        var invitation = await SendAsync(client, HttpMethod.Post, $"{business}/invitations", Customer(owner), new { email = $"{subject}@example.com", role }, HttpStatusCode.Created);
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer(subject));
        await SendAsync(client, HttpMethod.Post, "/api/v1/invitations/accept", Customer(subject), new { token = invitation.GetProperty("link").GetString()!.Split('#')[^1] });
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
                services.AddSingleton<IMediaStore>(store);
            });
        });
    }

    private string Customer(string subject)
    {
        var now = DateTime.UtcNow;
        return new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = CustomerIssuer,
            Subject = new ClaimsIdentity(
            [
                new Claim("sub", subject), new Claim("username", subject), new Claim("token_use", "access"),
                new Claim("client_id", "customer-client"),
                new Claim("auth_time", new DateTimeOffset(now.AddHours(-1)).ToUnixTimeSeconds().ToString(CultureInfo.InvariantCulture))
            ]),
            NotBefore = now.AddMinutes(-1),
            IssuedAt = now.AddMinutes(-1),
            Expires = now.AddMinutes(10),
            SigningCredentials = new SigningCredentials(new RsaSecurityKey(rsa) { KeyId = "test-key" }, SecurityAlgorithms.RsaSha256)
        });
    }

    private static async Task<HttpResponseMessage> RawAsync(HttpClient client, HttpMethod method, string path, string? token, object? body = null, string? ifMatch = null)
    {
        using var request = new HttpRequestMessage(method, path);
        if (token is not null)
        {
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }

        if (ifMatch is not null)
        {
            request.Headers.TryAddWithoutValidation("If-Match", ifMatch);
        }

        if (body is not null)
        {
            request.Content = JsonContent.Create(body, body.GetType());
        }

        return await client.SendAsync(request);
    }

    private static async Task<JsonElement> SendAsync(HttpClient client, HttpMethod method, string path, string token, object? body = null, HttpStatusCode expected = HttpStatusCode.OK, string? ifMatch = null)
    {
        var response = await RawAsync(client, method, path, token, body, ifMatch);
        var text = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(expected, $"{method} {path} answered {text}");
        return text.Length == 0 ? default : JsonSerializer.Deserialize<JsonElement>(text);
    }

    private sealed class FakeCognito : ICognitoUserReader
    {
        public Task<CognitoUser> GetAsync(string issuer, string username, CancellationToken cancellationToken) =>
            Task.FromResult(new CognitoUser($"{username}@example.com", true));
    }
}
