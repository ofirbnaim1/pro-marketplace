using System.Net;
using System.Text.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.IdentityModel.JsonWebTokens;
using ProMarket.Api.LocalDevelopment;
using Xunit;

namespace ProMarket.UnitTests.Api;

/// <summary>
/// The development-only adapters (local sign-in, the file picture store) switch on only with an explicit
/// PROMARKET_ENVIRONMENT=local outside Lambda, and a switch set anywhere else stops the API at startup.
/// </summary>
[Collection(ApiHostGroup.Name)]
public sealed class LocalDevelopmentModeTests
{
    [Theory]
    [InlineData(null, null, false)]
    [InlineData("dev", null, false)]
    [InlineData("prod", null, false)]
    [InlineData("Local", null, false)]
    [InlineData("local", "promarket-dev-api", false)]
    [InlineData("local", null, true)]
    public void IsLocal_OnlyForAnExplicitLocalEnvironment_OutsideLambda(string? environment, string? lambda, bool expected)
    {
        LocalDevelopmentMode.IsLocal(Configuration(environment, lambda)).Should().Be(expected);
    }

    [Theory]
    [InlineData(null, null)]
    [InlineData("dev", null)]
    [InlineData("prod", null)]
    [InlineData("local", "promarket-prod-api")]
    public void TheSwitches_Throw_OutsideALocalRun(string? environment, string? lambda)
    {
        var configuration = Configuration(environment, lambda, ("PROMARKET_LOCAL_SIGN_IN", "true"), ("MEDIA_LOCAL_DIRECTORY", "/tmp/media"));

        FluentActions.Invoking(() => LocalDevelopmentMode.SignInEnabled(configuration)).Should().Throw<InvalidOperationException>();
        FluentActions.Invoking(() => LocalDevelopmentMode.MediaDirectoryOf(configuration)).Should().Throw<InvalidOperationException>();
        FluentActions.Invoking(() => LocalDevelopmentMode.DailyRunEnabled(Configuration(environment, lambda, ("PROMARKET_LOCAL_DAILY_RUN", "true"))))
            .Should().Throw<InvalidOperationException>();
    }

    [Fact]
    public void TheSwitches_AreOff_WhenNotSet_InAnyEnvironment()
    {
        LocalDevelopmentMode.SignInEnabled(Configuration("prod", "promarket-prod-api")).Should().BeFalse();
        LocalDevelopmentMode.MediaDirectoryOf(Configuration("prod", "promarket-prod-api")).Should().BeNull();
        LocalDevelopmentMode.DailyRunEnabled(Configuration("prod", "promarket-prod-api")).Should().BeFalse();
    }

    [Theory]
    [InlineData("dev")]
    [InlineData("prod")]
    [InlineData("staging")]
    public void TheApi_RefusesToStart_WithTheLocalDailyRun_InADeployedEnvironment(string environment)
    {
        using var factory = Host(("PROMARKET_ENVIRONMENT", environment), ("PROMARKET_LOCAL_DAILY_RUN", "true"));

        FluentActions.Invoking(() => factory.CreateClient()).Should().Throw<InvalidOperationException>().WithMessage("*PROMARKET_LOCAL_DAILY_RUN*local development only*");
    }

    [Fact]
    public async Task WithoutTheSwitch_TheDailyRunRoute_DoesNotExist()
    {
        using var factory = Host(("PROMARKET_ENVIRONMENT", "local"));
        var client = factory.CreateClient();

        var response = await client.PostAsync("/local-dev/daily-run", null);

        // Not mapped: the fallback policy answers for an unknown route.
        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public void TheApi_RefusesToStart_WithLocalSignIn_InADeployedEnvironment()
    {
        using var factory = Host(("PROMARKET_ENVIRONMENT", "dev"), ("PROMARKET_LOCAL_SIGN_IN", "true"));

        FluentActions.Invoking(() => factory.CreateClient()).Should().Throw<InvalidOperationException>().WithMessage("*local development only*");
    }

    [Fact]
    public async Task WithoutTheSwitch_TheLocalSignInRoutes_DoNotExist()
    {
        using var factory = Host(("PROMARKET_ENVIRONMENT", "local"));
        var client = factory.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });

        var response = await client.GetAsync(Authorize("local-client-web", "http://localhost:5174/auth/callback"));

        // Not mapped: the fallback policy answers for an unknown route.
        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task InALocalRun_TheSignInPage_IssuesACognitoShapedToken_WithPkce()
    {
        using var factory = Host(("PROMARKET_ENVIRONMENT", "local"), ("PROMARKET_LOCAL_SIGN_IN", "true"), ("PROMARKET_LOCAL_SIGN_IN_KEY_FILE", "none"));
        var client = factory.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });
        const string redirect = "http://localhost:5174/auth/callback";

        var page = await client.GetAsync(Authorize("local-client-web", redirect));
        page.StatusCode.Should().Be(HttpStatusCode.OK);
        (await page.Content.ReadAsStringAsync()).Should().Contain("dana.demo@example.com");

        (await client.GetAsync(Authorize("local-client-web", "https://evil.example/cb"))).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await client.GetAsync(Authorize("another-client", redirect))).StatusCode.Should().Be(HttpStatusCode.BadRequest);

        const string verifier = "a-verifier-of-enough-length-for-the-test-0123456789";
        var challenge = Microsoft.IdentityModel.Tokens.Base64UrlEncoder.Encode(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.ASCII.GetBytes(verifier)));
        var chosen = await client.GetAsync($"/local-auth/choose?client_id=local-client-web&redirect_uri={Uri.EscapeDataString(redirect)}&state=s1&code_challenge={challenge}&user=local-demo-pro");
        chosen.StatusCode.Should().Be(HttpStatusCode.Redirect);
        var location = chosen.Headers.Location!.ToString();
        location.Should().StartWith(redirect).And.Contain("state=s1");
        var code = Uri.UnescapeDataString(location.Split("code=")[1].Split('&')[0]);

        var wrong = await client.PostAsync("/local-auth/oauth2/token", Form(("grant_type", "authorization_code"), ("client_id", "local-client-web"), ("code", code), ("redirect_uri", redirect), ("code_verifier", "wrong")));
        wrong.StatusCode.Should().Be(HttpStatusCode.BadRequest, "a wrong verifier uses up the code");

        chosen = await client.GetAsync($"/local-auth/choose?client_id=local-client-web&redirect_uri={Uri.EscapeDataString(redirect)}&state=s2&code_challenge={challenge}&user=local-demo-pro");
        code = Uri.UnescapeDataString(chosen.Headers.Location!.ToString().Split("code=")[1].Split('&')[0]);
        var token = await client.PostAsync("/local-auth/oauth2/token", Form(("grant_type", "authorization_code"), ("client_id", "local-client-web"), ("code", code), ("redirect_uri", redirect), ("code_verifier", verifier)));
        token.StatusCode.Should().Be(HttpStatusCode.OK);
        var body = JsonSerializer.Deserialize<JsonElement>(await token.Content.ReadAsStringAsync());
        var access = new JsonWebToken(body.GetProperty("access_token").GetString());
        access.Issuer.Should().Be(LocalSignIn.Issuer);
        access.Subject.Should().Be("local-demo-pro");
        access.GetClaim("token_use").Value.Should().Be("access");
        access.GetClaim("client_id").Value.Should().Be("local-client-web");
        access.GetClaim("username").Value.Should().Be("avi.demo@example.com");

        var refreshed = await client.PostAsync("/local-auth/oauth2/token", Form(("grant_type", "refresh_token"), ("client_id", "local-client-web"), ("refresh_token", body.GetProperty("refresh_token").GetString()!)));
        refreshed.StatusCode.Should().Be(HttpStatusCode.OK);
        var other = await client.PostAsync("/local-auth/oauth2/token", Form(("grant_type", "refresh_token"), ("client_id", "local-admin-web"), ("refresh_token", body.GetProperty("refresh_token").GetString()!)));
        other.StatusCode.Should().Be(HttpStatusCode.BadRequest, "a refresh token works only for its own client");
    }

    [Fact]
    public async Task InALocalRun_TheOperatorSignIn_IsItsOwnClient_AndEachTokenWorksOnlyOnItsOwnRoutes()
    {
        // Task OPS-1: like Cognito's two pools (ADR-0023), a console token never reaches /api/v1/platform/*, and the
        // operator's token never reaches the customer routes.
        using var factory = Host(("PROMARKET_ENVIRONMENT", "local"), ("PROMARKET_LOCAL_SIGN_IN", "true"), ("PROMARKET_LOCAL_SIGN_IN_KEY_FILE", "none"));
        var client = factory.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });
        const string operatorRedirect = "http://localhost:5173/operator/auth/callback";

        var page = await (await client.GetAsync(Authorize(LocalSignIn.OperatorWebClientId, operatorRedirect))).Content.ReadAsStringAsync();
        page.Should().Contain("operator.demo@example.com").And.NotContain("dana.demo@example.com");
        var consolePage = await (await client.GetAsync(Authorize(LocalSignIn.AdminWebClientId, "http://localhost:5173/auth/callback"))).Content.ReadAsStringAsync();
        consolePage.Should().Contain("avi.demo@example.com").And.NotContain("operator.demo@example.com");

        var operatorToken = await TokenAsync(client, LocalSignIn.OperatorWebClientId, operatorRedirect, LocalSignIn.OperatorSubject);
        var consoleToken = await TokenAsync(client, LocalSignIn.AdminWebClientId, "http://localhost:5173/auth/callback", LocalSignIn.OperatorSubject);

        (await SendAsync(client, HttpMethod.Get, "/api/v1/platform/subscriptions", consoleToken)).StatusCode
            .Should().Be(HttpStatusCode.Unauthorized, "the console's client is not the operator pool's");
        (await SendAsync(client, HttpMethod.Post, "/api/v1/session", operatorToken)).StatusCode
            .Should().Be(HttpStatusCode.Unauthorized, "the operator's client is not the customer pool's");
    }

    private static async Task<string> TokenAsync(HttpClient client, string clientId, string redirect, string subject)
    {
        var chosen = await client.GetAsync($"/local-auth/choose?client_id={clientId}&redirect_uri={Uri.EscapeDataString(redirect)}&state=s&user={subject}");
        var code = Uri.UnescapeDataString(chosen.Headers.Location!.ToString().Split("code=")[1].Split('&')[0]);
        var token = await client.PostAsync("/local-auth/oauth2/token", Form(("grant_type", "authorization_code"), ("client_id", clientId), ("code", code), ("redirect_uri", redirect)));
        token.StatusCode.Should().Be(HttpStatusCode.OK);
        return JsonSerializer.Deserialize<JsonElement>(await token.Content.ReadAsStringAsync()).GetProperty("access_token").GetString()!;
    }

    private static Task<HttpResponseMessage> SendAsync(HttpClient client, HttpMethod method, string path, string token)
    {
        var request = new HttpRequestMessage(method, path);
        request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", token);
        return client.SendAsync(request);
    }

    private static string Authorize(string clientId, string redirect) =>
        $"/local-auth/oauth2/authorize?client_id={clientId}&redirect_uri={Uri.EscapeDataString(redirect)}&state=x&response_type=code";

    private static FormUrlEncodedContent Form(params (string Key, string Value)[] fields) =>
        new(fields.Select(f => new KeyValuePair<string, string>(f.Key, f.Value)));

    private static WebApplicationFactory<Program> Host(params (string Key, string Value)[] settings) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            foreach (var (key, value) in settings)
            {
                builder.UseSetting(key, value);
            }
        });

    private static IConfiguration Configuration(string? environment, string? lambda, params (string Key, string Value)[] more)
    {
        var values = new Dictionary<string, string?> { ["PROMARKET_ENVIRONMENT"] = environment, ["AWS_LAMBDA_FUNCTION_NAME"] = lambda };
        foreach (var (key, value) in more)
        {
            values[key] = value;
        }

        return new ConfigurationBuilder().AddInMemoryCollection(values).Build();
    }
}
