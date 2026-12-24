using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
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
using Npgsql;
using ProMarket.Api.DependencyInjection;
using ProMarket.IntegrationTests.DatabaseMigrator;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Billing.Providers;
using ProMarket.Platform.Modules.Identity.Application;
using Xunit;

namespace ProMarket.IntegrationTests.Api;

/// <summary>
/// The subscription through the real API host and a migrated PostgreSQL 18 (docs/53, task M-9): a new business's trial,
/// the plan choices, choosing Pro, the fake provider's hosted page for anyone with its link, the signed webhook that
/// activates it, the payment history, cancel and resume, and refused webhooks. Fictional businesses only.
/// </summary>
public sealed class BillingFlowTests(PostgresFixture postgres) : IClassFixture<PostgresFixture>, IDisposable
{
    private const string CustomerIssuer = "https://cognito-idp.eu-central-1.amazonaws.com/eu-central-1_Customers";
    private const string WebhookKey = "billing-flow-test-webhook-key";

    private readonly RSA rsa = RSA.Create(2048);

    public void Dispose() => rsa.Dispose();

    [Fact]
    public async Task AnOwner_ChoosesPro_PaysOnTheFakePage_AndSeesTheHistory()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (business, _) = await BusinessAsync(client, "owner", "מיזוג השרון");
        var owner = Customer("owner");

        var trial = await SendAsync(client, HttpMethod.Get, $"{business}/billing", owner);
        trial.GetProperty("state").GetString().Should().Be("trialing");
        trial.GetProperty("plan").GetProperty("planKey").GetString().Should().Be("trial");
        trial.GetProperty("onlinePayments").GetBoolean().Should().BeTrue("the fake provider is on locally and in tests");
        var choices = (await SendAsync(client, HttpMethod.Get, $"{business}/billing/plans", owner)).GetProperty("items").EnumerateArray().ToList();
        choices.Select(c => $"{c.GetProperty("plan").GetProperty("planKey").GetString()} {c.GetProperty("change").GetString()} {c.GetProperty("available").GetBoolean()}")
            .Should().Equal("founders checkout False", "pro checkout True", "team checkout True");
        choices[0].GetProperty("unavailableReason").GetString().Should().Be("billing.founders_needs_area");

        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer("stranger"));
        await SendAsync(client, HttpMethod.Post, $"{business}/billing/plan", Customer("stranger"), new { planKey = "pro" }, HttpStatusCode.NotFound);
        var change = await SendAsync(client, HttpMethod.Post, $"{business}/billing/plan", owner, new { planKey = "pro" });
        change.GetProperty("outcome").GetString().Should().Be("checkout");
        var url = change.GetProperty("checkoutUrl").GetString()!;
        var token = url["/pay/fake/".Length..];

        var page = await SendAsync(client, HttpMethod.Get, $"/api/v1/public/fake-payments/{token}", null);
        page.GetProperty("planName").GetString().Should().Be("מקצועי");
        page.GetProperty("amountMinor").GetInt64().Should().Be(6900);
        page.EnumerateObject().Select(p => p.Name).Should().BeEquivalentTo("businessName", "planName", "amountMinor", "currency", "status");
        await SendAsync(client, HttpMethod.Get, "/api/v1/public/fake-payments/not-a-real-token-0000", null, expected: HttpStatusCode.NotFound);

        var back = await SendAsync(client, HttpMethod.Post, $"/api/v1/public/fake-payments/{token}", null, new { outcome = "succeeded" });
        back.GetProperty("returnUrl").GetString().Should().EndWith($"/billing?checkout={change.GetProperty("checkoutId").GetGuid()}");

        var checkout = await SendAsync(client, HttpMethod.Get, $"{business}/billing/checkouts/{change.GetProperty("checkoutId").GetGuid()}", owner);
        checkout.GetProperty("status").GetString().Should().Be("succeeded");
        var active = await SendAsync(client, HttpMethod.Get, $"{business}/billing", owner);
        active.GetProperty("state").GetString().Should().Be("active");
        active.GetProperty("cardLast4").GetString().Should().Be("4242");
        var invoices = (await SendAsync(client, HttpMethod.Get, $"{business}/billing/invoices", owner)).GetProperty("items").EnumerateArray().ToList();
        invoices.Should().ContainSingle().Which.GetProperty("amountMinor").GetInt64().Should().Be(6900);

        (await SendAsync(client, HttpMethod.Post, $"{business}/billing/cancel", owner)).GetProperty("cancelAtPeriodEnd").GetBoolean().Should().BeTrue();
        (await SendAsync(client, HttpMethod.Post, $"{business}/billing/resume", owner)).GetProperty("cancelAtPeriodEnd").GetBoolean().Should().BeFalse();
    }

    [Fact]
    public async Task Webhooks_NeedTheProvidersSignature_AndAnEnabledProvider()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var (business, _) = await BusinessAsync(client, "owner", "אינסטלציה ברק");
        var change = await SendAsync(client, HttpMethod.Post, $"{business}/billing/plan", Customer("owner"), new { planKey = "team" });
        var token = change.GetProperty("checkoutUrl").GetString()!["/pay/fake/".Length..];
        var (body, signature) = new FakePaymentProvider(Encoding.UTF8.GetBytes(WebhookKey)).CheckoutOutcome(token, "succeeded", false, 12900);

        (await PostWebhookAsync(client, "fake", body, "deadbeef")).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await PostWebhookAsync(client, "grow", body, signature)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        var first = await PostWebhookAsync(client, "fake", body, signature);
        first.StatusCode.Should().Be(HttpStatusCode.OK);
        (await first.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("result").GetString().Should().Be("received");
        (await (await PostWebhookAsync(client, "fake", body, signature)).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("result").GetString().Should().Be("duplicate");

        (await SendAsync(client, HttpMethod.Get, $"{business}/billing", Customer("owner"))).GetProperty("plan").GetProperty("planKey").GetString().Should().Be("team");
    }

    private static async Task<HttpResponseMessage> PostWebhookAsync(HttpClient client, string provider, string body, string signature)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, $"/api/v1/webhooks/billing/{provider}") { Content = new StringContent(body, Encoding.UTF8, "application/json") };
        request.Headers.TryAddWithoutValidation(FakePaymentProvider.SignatureHeader, signature);
        return await client.SendAsync(request);
    }

    private async Task<(string Path, Guid Id)> BusinessAsync(HttpClient client, string owner, string displayName)
    {
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", Customer(owner));
        var created = await SendAsync(client, HttpMethod.Post, "/api/v1/organizations", Customer(owner), new { displayName, slug = $"biz-{Guid.NewGuid():N}"[..20] }, HttpStatusCode.Created);
        var id = created.GetProperty("id").GetGuid();
        return ($"/api/v1/organizations/{id}", id);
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
            builder.UseSetting("PROMARKET_FAKE_PAYMENTS_SECRET", WebhookKey);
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

    private static async Task<JsonElement> SendAsync(HttpClient client, HttpMethod method, string path, string? token, object? body = null, HttpStatusCode expected = HttpStatusCode.OK, string? ifMatch = null)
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
