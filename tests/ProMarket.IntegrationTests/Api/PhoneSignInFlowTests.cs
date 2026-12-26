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
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;
using Microsoft.IdentityModel.Tokens;
using ProMarket.Api.DependencyInjection;
using ProMarket.Api.Identity.PhoneSignIn;
using ProMarket.IntegrationTests.DatabaseMigrator;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Identity.Application;
using ProMarket.Platform.Modules.Media;
using Xunit;

namespace ProMarket.IntegrationTests.Api;

/// <summary>
/// Phone sign-in (M-6, docs/56 section 3) through the real API host and a migrated PostgreSQL 18, with the local code
/// sender and the local session issuer: a new phone gets an account and a session, the next sign-in reaches the same
/// account, wrong codes, expiry, the resend wait and the per-phone limit hold, codes are stored only as HMACs, and a
/// signed-in email account can add its phone and then sign in with it. Fictional people and numbers only.
/// </summary>
public sealed class PhoneSignInFlowTests(PostgresFixture postgres) : IClassFixture<PostgresFixture>, IDisposable
{
    private const string CustomerIssuer = "https://cognito-idp.eu-central-1.amazonaws.com/eu-central-1_Customers";
    private const string TestIpHeader = "X-Test-Client-Ip";
    private const string Maya = "050-2345678";
    private const string MayaE164 = "+972502345678";

    private readonly RSA rsa = RSA.Create(2048);

    public void Dispose() => rsa.Dispose();

    [Fact]
    public async Task ANewPhone_GetsAnAccountAndASession_AndTheNextSignInReachesTheSameAccount()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db, ("PhoneSignIn:ResendCooldownSeconds", "1"));
        var client = factory.CreateClient();

        var challenge = await StartAsync(client, Maya);
        challenge.GetProperty("maskedPhone").GetString().Should().Be("050-***-5678");
        challenge.GetProperty("channel").GetString().Should().Be("local");
        challenge.GetProperty("codeLength").GetInt32().Should().Be(6);
        challenge.GetProperty("resendAfterSeconds").GetInt32().Should().Be(1);

        var wrong = await PostAsync(client, "/api/v1/auth/phone/verify", new { challengeId = Id(challenge), code = Wrong(CodeOf(factory, MayaE164)) });
        await ShouldBeProblemAsync(wrong, HttpStatusCode.BadRequest, "phone_sign_in.code_mismatch");

        var session = await VerifyAsync(client, challenge, CodeOf(factory, MayaE164));
        session.GetProperty("accountCreated").GetBoolean().Should().BeTrue();
        session.GetProperty("tokenType").GetString().Should().Be("Bearer");
        session.GetProperty("expiresIn").GetInt32().Should().Be(3600);
        var token = session.GetProperty("accessToken").GetString()!;

        var me = await SendAsync(client, HttpMethod.Post, "/api/v1/session", token);
        me.GetProperty("phone").GetString().Should().Be(MayaE164);
        me.GetProperty("phoneVerified").GetBoolean().Should().BeTrue();
        me.GetProperty("email").ValueKind.Should().Be(JsonValueKind.Null);
        var accountId = me.GetProperty("id").GetGuid();
        (await SendAsync(client, HttpMethod.Get, "/api/v1/me", token)).GetProperty("id").GetGuid().Should().Be(accountId);

        // The customer routes take the phone token like a Cognito one: writing a review (M-8) gets the review rules'
        // answer (an empty body is a 400), not 401.
        var review = await RawAsync(client, HttpMethod.Post, "/api/v1/reviews", token, new { });
        review.StatusCode.Should().NotBe(HttpStatusCode.Unauthorized).And.NotBe(HttpStatusCode.NotFound);

        // A phone-only professional can open a business (a verified phone is enough, M-6).
        await SendAsync(client, HttpMethod.Post, "/api/v1/organizations", token, new { displayName = "אינסטלציה מאיה", slug = $"maya-{Guid.NewGuid():N}"[..20] }, HttpStatusCode.Created);

        // The same phone, typed differently, a moment later: the same account, not a new one.
        await Task.Delay(1100);
        var again = await StartAsync(client, "+972 50 234 5678");
        var second = await VerifyAsync(client, again, CodeOf(factory, MayaE164));
        second.GetProperty("accountCreated").GetBoolean().Should().BeFalse();
        (await SendAsync(client, HttpMethod.Post, "/api/v1/session", second.GetProperty("accessToken").GetString()!)).GetProperty("id").GetGuid().Should().Be(accountId);

        // Refresh: a new access token for the same account; an access token is not a refresh token.
        var refreshed = await SendAsync(client, HttpMethod.Post, "/api/v1/auth/phone/refresh", null, new { refreshToken = session.GetProperty("refreshToken").GetString() });
        (await SendAsync(client, HttpMethod.Get, "/api/v1/me", refreshed.GetProperty("accessToken").GetString()!)).GetProperty("id").GetGuid().Should().Be(accountId);
        await ShouldBeProblemAsync(await PostAsync(client, "/api/v1/auth/phone/refresh", new { refreshToken = token }), HttpStatusCode.Unauthorized, "auth.unauthorized");

        // A used code does not sign in twice.
        await ShouldBeProblemAsync(await PostAsync(client, "/api/v1/auth/phone/verify", new { challengeId = Id(again), code = CodeOf(factory, MayaE164) }), HttpStatusCode.BadRequest, "phone_sign_in.code_expired");

        // Audit: sent, created, succeeded; no phone number in the events.
        var actions = (string)(await db.AsMasterAsync("SELECT string_agg(action, ',' ORDER BY occurred_at) FROM audit.audit_events WHERE action LIKE 'phone_sign_in.%' OR action = 'account.created'"))!;
        actions.Should().Contain("phone_sign_in.code_sent").And.Contain("account.created").And.Contain("phone_sign_in.succeeded");
        ((string)(await db.AsMasterAsync("SELECT string_agg(data::text, '|') FROM audit.audit_events"))!).Should().NotContain("2345678").And.NotContain("+972");
    }

    [Fact]
    public async Task Codes_AreStoredAsHmacs_NotAsCodes()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();

        var challenge = await StartAsync(client, Maya);
        var code = CodeOf(factory, MayaE164);
        var stored = (byte[])(await db.AsMasterAsync("SELECT code_hash FROM identity.phone_sign_in_challenges WHERE id = $1", Id(challenge)))!;

        stored.Should().HaveCount(32);
        stored.Should().NotEqual(SHA256.HashData(Encoding.UTF8.GetBytes(code)), "a plain hash of a six-digit code can be reversed");
        Convert.ToHexString(stored).Should().NotContain(code);
        ((string)(await db.AsMasterAsync("SELECT row_to_json(c)::text FROM identity.phone_sign_in_challenges c"))!).Should().NotContain($"\"{code}\"");
    }

    [Fact]
    public async Task TheFifthWrongCode_EndsTheCode()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        var client = factory.CreateClient();
        var challenge = await StartAsync(client, Maya);
        var wrong = Wrong(CodeOf(factory, MayaE164));

        for (var i = 0; i < 4; i++)
        {
            await ShouldBeProblemAsync(await PostAsync(client, "/api/v1/auth/phone/verify", new { challengeId = Id(challenge), code = wrong }), HttpStatusCode.BadRequest, "phone_sign_in.code_mismatch");
        }

        await ShouldBeProblemAsync(await PostAsync(client, "/api/v1/auth/phone/verify", new { challengeId = Id(challenge), code = wrong }), (HttpStatusCode)429, "phone_sign_in.too_many_attempts");
        await ShouldBeProblemAsync(
            await PostAsync(client, "/api/v1/auth/phone/verify", new { challengeId = Id(challenge), code = CodeOf(factory, MayaE164) }),
            (HttpStatusCode)429, "phone_sign_in.too_many_attempts");
        (await db.AsMasterAsync("SELECT count(*) FROM audit.audit_events WHERE action = 'phone_sign_in.locked'")).Should().Be(1L);
    }

    [Fact]
    public async Task ACode_Expires_AndANewCodeReplacesTheOldOne_AfterTheResendWait()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db, ("PhoneSignIn:CodeLifetimeSeconds", "1"), ("PhoneSignIn:ResendCooldownSeconds", "2"));
        var client = factory.CreateClient();

        var first = await StartAsync(client, Maya);
        var firstCode = CodeOf(factory, MayaE164);

        var tooSoon = await PostAsync(client, "/api/v1/auth/phone/start", new { phone = Maya });
        await ShouldBeProblemAsync(tooSoon, (HttpStatusCode)429, "phone_sign_in.resend_too_soon");
        tooSoon.Headers.RetryAfter!.Delta!.Value.Should().BeGreaterThan(TimeSpan.Zero).And.BeLessThanOrEqualTo(TimeSpan.FromSeconds(2));

        await Task.Delay(1500);
        await ShouldBeProblemAsync(await PostAsync(client, "/api/v1/auth/phone/verify", new { challengeId = Id(first), code = firstCode }), HttpStatusCode.BadRequest, "phone_sign_in.code_expired");

        await Task.Delay(700);
        var second = await StartAsync(client, Maya);
        Id(second).Should().NotBe(Id(first));
        (await db.AsMasterAsync("SELECT superseded_at IS NOT NULL FROM identity.phone_sign_in_challenges WHERE id = $1", Id(first))).Should().Be(true);
    }

    [Fact]
    public async Task Codes_AreLimitedPerPhone_AndPerAddress()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db, ("PhoneSignIn:ResendCooldownSeconds", "1"), ("PhoneSignIn:SendsPerPhonePerHour", "2"), ("PhoneSignIn:SendsPerIpPerHour", "3"));
        var client = factory.CreateClient();

        await StartAsync(client, Maya, ip: "198.51.100.7");
        await Task.Delay(1100);
        await StartAsync(client, Maya, ip: "198.51.100.8");
        await Task.Delay(1100);
        var limited = await PostAsync(client, "/api/v1/auth/phone/start", new { phone = Maya }, ip: "198.51.100.9");
        await ShouldBeProblemAsync(limited, (HttpStatusCode)429, "rate_limited");

        // The address: one code to Noa from .7 is its second, Tal's its third, and Lior's the fourth is refused.
        await StartAsync(client, "052-7654321", ip: "198.51.100.7");
        await StartAsync(client, "054-4567890", ip: "198.51.100.7");
        await ShouldBeProblemAsync(await PostAsync(client, "/api/v1/auth/phone/start", new { phone = "053-9998877" }, ip: "198.51.100.7"), (HttpStatusCode)429, "rate_limited");
    }

    [Fact]
    public async Task APhone_HasADailyCeiling_OnCodes_AndOnWrongCodes_AcrossAddresses()
    {
        // SEC-1 F-5: the hour's limits per phone and per address still let many addresses guess for a whole day.
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(
            db,
            ("PhoneSignIn:ResendCooldownSeconds", "1"),
            ("PhoneSignIn:SendsPerPhonePerHour", "50"),
            ("PhoneSignIn:SendsPerPhonePerDay", "3"),
            ("PhoneSignIn:WrongCodesPerPhonePerDay", "4"));
        var client = factory.CreateClient();

        for (var i = 0; i < 3; i++)
        {
            await StartAsync(client, Maya, ip: $"198.51.100.{20 + i}");
            await Task.Delay(1100);
        }

        var daily = await PostAsync(client, "/api/v1/auth/phone/start", new { phone = Maya }, ip: "198.51.100.30");
        await ShouldBeProblemAsync(daily, (HttpStatusCode)429, "phone_sign_in.daily_limit");
        daily.Headers.RetryAfter!.Delta!.Value.Should().BeGreaterThan(TimeSpan.FromHours(23));

        // Wrong codes add up over a phone's codes: three on one, one on the next, then even the right code is refused.
        const string Noa = "052-7654321";
        var first = await StartAsync(client, Noa, ip: "198.51.100.40");
        var wrong = Wrong(CodeOf(factory, "+972527654321"));
        for (var i = 0; i < 3; i++)
        {
            await ShouldBeProblemAsync(await PostAsync(client, "/api/v1/auth/phone/verify", new { challengeId = Id(first), code = wrong }, ip: $"198.51.100.{41 + i}"), HttpStatusCode.BadRequest, "phone_sign_in.code_mismatch");
        }

        await Task.Delay(1100);
        var second = await StartAsync(client, Noa, ip: "198.51.100.50");
        var right = CodeOf(factory, "+972527654321");
        await ShouldBeProblemAsync(await PostAsync(client, "/api/v1/auth/phone/verify", new { challengeId = Id(second), code = Wrong(right) }, ip: "198.51.100.51"), HttpStatusCode.BadRequest, "phone_sign_in.code_mismatch");
        await ShouldBeProblemAsync(await PostAsync(client, "/api/v1/auth/phone/verify", new { challengeId = Id(second), code = right }, ip: "198.51.100.52"), (HttpStatusCode)429, "phone_sign_in.daily_limit");
        await Task.Delay(1100);
        await ShouldBeProblemAsync(await PostAsync(client, "/api/v1/auth/phone/start", new { phone = Noa }, ip: "198.51.100.53"), (HttpStatusCode)429, "phone_sign_in.daily_limit");
    }

    [Fact]
    public async Task TheDailyCaps_AndTheDaysSendBudget_StopSendsBeforeAnyCodeIsMade()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(
            db,
            ("PhoneSignIn:ResendCooldownSeconds", "1"),
            ("PhoneSignIn:SendsPerPhonePerDay", "2"),
            ("PhoneSignIn:SendsPerIpPerDay", "50"),
            ("PhoneSignIn:DailySendBudget", "5"));
        var client = factory.CreateClient();

        // A phone: two codes a day, the third is refused with 429 (OPS-1).
        await StartAsync(client, Maya, ip: "198.51.100.21");
        await Task.Delay(1100);
        await StartAsync(client, Maya, ip: "198.51.100.22");
        await Task.Delay(1100);
        var phoneCap = await PostAsync(client, "/api/v1/auth/phone/start", new { phone = Maya }, ip: "198.51.100.23");
        await ShouldBeProblemAsync(phoneCap, (HttpStatusCode)429, "phone_sign_in.daily_limit");
        phoneCap.Headers.RetryAfter.Should().NotBeNull();

        // The day's budget is 5 sends: three used (the third was refused by the phone's own daily limit, which still counts), two more, then everyone gets 503 until midnight UTC.
        await StartAsync(client, "052-7654321", ip: "198.51.100.24");
        await StartAsync(client, "054-4567890", ip: "198.51.100.25");
        var exhausted = await PostAsync(client, "/api/v1/auth/phone/start", new { phone = "053-9998877" }, ip: "198.51.100.26");
        await ShouldBeProblemAsync(exhausted, HttpStatusCode.ServiceUnavailable, "phone_sign_in.budget_exhausted");

        // Nothing was made for the refused one, and the counters hold hashes, never a number or an address.
        (await db.AsMasterAsync("SELECT count(*) FROM identity.phone_sign_in_challenges WHERE phone_e164 = '+972539998877'")).Should().Be(0L);
        ((string)(await db.AsMasterAsync("SELECT string_agg(bucket, ',') FROM identity.rate_counters WHERE bucket LIKE 'phone.send.%'"))!).Should().Contain("phone.send.all");
    }

    [Fact]
    public async Task TheManualSwitch_StopsEverySend()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db, ("PhoneSignIn:SendsDisabled", "true"));
        var client = factory.CreateClient();

        await ShouldBeProblemAsync(await PostAsync(client, "/api/v1/auth/phone/start", new { phone = Maya }), HttpStatusCode.ServiceUnavailable, "phone_sign_in.unavailable");
    }

    [Theory]
    [InlineData("03-1234567")]
    [InlineData("+1 202 555 0143")]
    [InlineData("12345")]
    [InlineData("")]
    public async Task OnlyIsraeliMobiles_CanAskForACode(string phone)
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db);
        await ShouldBeProblemAsync(await PostAsync(factory.CreateClient(), "/api/v1/auth/phone/start", new { phone }), HttpStatusCode.BadRequest, "phone.invalid");
    }

    [Fact]
    public async Task ASignedInEmailAccount_AddsItsPhone_AndThenSignsInWithIt()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db, ("PhoneSignIn:ResendCooldownSeconds", "1"));
        var client = factory.CreateClient();
        var noa = Customer("noa");
        var account = (await SendAsync(client, HttpMethod.Post, "/api/v1/session", noa)).GetProperty("id").GetGuid();

        var link = await SendAsync(client, HttpMethod.Post, "/api/v1/me/phone", noa, new { phone = "052-7654321" }, HttpStatusCode.Accepted);
        var me = await SendAsync(client, HttpMethod.Post, "/api/v1/me/phone/verify", noa, new { challengeId = Id(link), code = CodeOf(factory, "+972527654321") });
        me.GetProperty("phone").GetString().Should().Be("+972527654321");
        me.GetProperty("email").GetString().Should().Be("noa@example.com");

        var challenge = await StartAsync(client, "0527654321");
        var session = await VerifyAsync(client, challenge, CodeOf(factory, "+972527654321"));
        session.GetProperty("accountCreated").GetBoolean().Should().BeFalse();
        var byPhone = await SendAsync(client, HttpMethod.Post, "/api/v1/session", session.GetProperty("accessToken").GetString()!);
        byPhone.GetProperty("id").GetGuid().Should().Be(account);
        byPhone.GetProperty("email").GetString().Should().Be("noa@example.com");

        // Another account can't take a phone that already signs in.
        var tal = Customer("tal");
        await SendAsync(client, HttpMethod.Post, "/api/v1/session", tal);
        await Task.Delay(1100);
        var steal = await SendAsync(client, HttpMethod.Post, "/api/v1/me/phone", tal, new { phone = "052-7654321" }, HttpStatusCode.Accepted);
        await ShouldBeProblemAsync(
            await RawAsync(client, HttpMethod.Post, "/api/v1/me/phone/verify", tal, new { challengeId = Id(steal), code = CodeOf(factory, "+972527654321") }),
            HttpStatusCode.Conflict, "phone.in_use");

        // A sign-in code is not a link code, and the other way round.
        await ShouldBeProblemAsync(
            await RawAsync(client, HttpMethod.Post, "/api/v1/me/phone/verify", tal, new { challengeId = Id(challenge), code = "123456" }),
            HttpStatusCode.BadRequest, "phone_sign_in.code_expired");
    }

    [Fact]
    public async Task WithoutPhoneSignIn_TheRoutesAnswer503()
    {
        await using var db = await MigratedDatabase.CreateAsync(postgres);
        using var factory = Factory(db, local: false);
        await ShouldBeProblemAsync(await PostAsync(factory.CreateClient(), "/api/v1/auth/phone/start", new { phone = Maya }), HttpStatusCode.ServiceUnavailable, "phone_sign_in.unavailable");
    }

    private static Guid Id(JsonElement challenge) => challenge.GetProperty("challengeId").GetGuid();

    private static string Wrong(string code) => ((int.Parse(code, CultureInfo.InvariantCulture) + 1) % 1_000_000).ToString("D6", CultureInfo.InvariantCulture);

    private static string CodeOf(WebApplicationFactory<Program> factory, string e164) =>
        factory.Services.GetRequiredService<LocalCodeSender>().Last[e164];

    private static async Task<JsonElement> StartAsync(HttpClient client, string phone, string? ip = null)
    {
        var response = await PostAsync(client, "/api/v1/auth/phone/start", new { phone }, ip);
        var text = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(HttpStatusCode.Accepted, text);
        return JsonSerializer.Deserialize<JsonElement>(text);
    }

    private static Task<JsonElement> VerifyAsync(HttpClient client, JsonElement challenge, string code) =>
        SendAsync(client, HttpMethod.Post, "/api/v1/auth/phone/verify", null, new { challengeId = Id(challenge), code });

    private static Task<HttpResponseMessage> PostAsync(HttpClient client, string path, object body, string? ip = null) =>
        RawAsync(client, HttpMethod.Post, path, null, body, ip);

    private static async Task ShouldBeProblemAsync(HttpResponseMessage response, HttpStatusCode status, string code)
    {
        var text = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(status, text);
        JsonSerializer.Deserialize<JsonElement>(text).GetProperty("code").GetString().Should().Be(code);
    }

    private WebApplicationFactory<Program> Factory(MigratedDatabase db, params (string Key, string Value)[] settings) => Factory(db, true, settings);

    private WebApplicationFactory<Program> Factory(MigratedDatabase db, bool local, params (string Key, string Value)[] settings)
    {
        var key = new RsaSecurityKey(rsa) { KeyId = "test-key" };
        return new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseSetting("DATABASE_APP_CONNECTION_STRING", db.ConnectionString(DatabaseRole.Application));
            builder.UseSetting("DATABASE_PLATFORM_CONNECTION_STRING", db.ConnectionString(DatabaseRole.Platform));
            builder.UseSetting("COGNITO_CLIENT_IDS", "customer-client");
            builder.UseSetting("COGNITO_OPERATOR_CLIENT_IDS", "operator-client");
            if (local)
            {
                builder.UseSetting(PhoneSignInRegistration.LocalSwitch, "true");
                builder.UseSetting("PHONE_SIGN_IN_LOCAL_KEY_FILE", "none");
            }

            foreach (var (name, value) in settings)
            {
                builder.UseSetting(name, value);
            }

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
                services.AddSingleton<IMediaStore>(new InMemoryMediaStore());
                services.AddSingleton<Microsoft.AspNetCore.Hosting.IStartupFilter, TestClientAddress>();
            });
        });
    }

    /// <summary>The test server has no client address; a test header plays API Gateway's source IP.</summary>
    private sealed class TestClientAddress : Microsoft.AspNetCore.Hosting.IStartupFilter
    {
        public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
        {
            app.Use(async (context, following) =>
            {
                context.Connection.RemoteIpAddress = context.Request.Headers.TryGetValue(TestIpHeader, out var value) && IPAddress.TryParse(value.ToString(), out var address)
                    ? address
                    : IPAddress.Parse("192.0.2.1");
                await following(context);
            });
            next(app);
        };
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

    private static async Task<HttpResponseMessage> RawAsync(HttpClient client, HttpMethod method, string path, string? token, object? body = null, string? ip = null)
    {
        using var request = new HttpRequestMessage(method, path);
        if (token is not null)
        {
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }

        if (ip is not null)
        {
            request.Headers.TryAddWithoutValidation(TestIpHeader, ip);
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
}
