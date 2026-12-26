using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FluentAssertions;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using ProMarket.Api.DependencyInjection;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.Modules.Notifications.Application;
using ProMarket.Platform.Modules.Notifications.Domain;
using ProMarket.Platform.Modules.Notifications.Infrastructure;
using Xunit;

namespace ProMarket.UnitTests.Notifications;

/// <summary>The WhatsApp channel's pieces that need no database (task M-7, docs/56 section 2.1).</summary>
public sealed class WhatsAppChannelTests
{
    private static readonly QuietWindow Night = new(new TimeOnly(22, 0), new TimeOnly(8, 0));
    private static readonly DateTime Afternoon = new(2026, 12, 27, 14, 0, 0, DateTimeKind.Unspecified);

    [Theory]
    [InlineData("inquiry.new", true, true, "queued", null)]
    [InlineData("inquiry.reply", true, false, "skipped", "no_consent")]
    [InlineData("review.request", false, true, "skipped", "undeliverable")]
    [InlineData("inquiry.message", true, true, "skipped", "channel_unavailable")]
    public void TheRouter_NeedsATemplateAVerifiedPhoneAndConsent(string kind, bool phone, bool consent, string status, string? reason)
    {
        var decision = WhatsAppRouter.Route(new WhatsAppRouteInput(kind, phone, consent, Night, Afternoon));
        decision.Channel.Should().Be("whatsapp");
        decision.Status.Should().Be(status);
        decision.SkipReason.Should().Be(reason);
        decision.NotBeforeLocal.Should().BeNull();
    }

    [Fact]
    public void InQuietHours_TheMessageWaitsForMorning()
    {
        var decision = WhatsAppRouter.Route(new WhatsAppRouteInput("inquiry.new", true, true, Night, new DateTime(2026, 12, 27, 23, 30, 0, DateTimeKind.Unspecified)));
        decision.Status.Should().Be("queued");
        decision.NotBeforeLocal.Should().Be(new DateTime(2026, 12, 28, 8, 0, 0, DateTimeKind.Unspecified));
    }

    [Fact]
    public void Limits_CapEachRecipientAndThePlatform()
    {
        var limits = WhatsAppLimits.Defaults;
        limits.Allows(0, 0, 0).Should().BeTrue();
        limits.Allows(5, 5, 5).Should().BeFalse("five an hour per person");
        limits.Allows(0, 20, 20).Should().BeFalse("twenty a day per person");
        limits.Allows(0, 0, 300).Should().BeFalse("three hundred a day in all");
        var settings = new Dictionary<string, string> { ["WhatsApp:PlatformPerDay"] = "10", ["WhatsApp:PerRecipientPerHour"] = "x" };
        WhatsAppLimits.From(key => settings.GetValueOrDefault(key))
            .Should().Be(new WhatsAppLimits(5, 20, 10));
        WhatsAppLimits.From(key => key == "WhatsApp:SendsDisabled" ? "true" : null).SendsDisabled.Should().BeTrue();
    }

    [Fact]
    public void EveryTemplate_IsAUtilityTemplateWithItsVariablesInPlace()
    {
        WhatsAppTemplates.Kinds.Should().BeEquivalentTo("inquiry.new", "inquiry.reply", "review.request");
        foreach (var template in WhatsAppTemplates.All)
        {
            template.Name.Should().MatchRegex("^promarket_[a-z_]+$");
            for (var i = 1; i <= template.Variables.Count; i++)
            {
                template.Body.Should().Contain("{{" + i + "}}");
            }

            template.Body.Should().NotStartWith("{{").And.NotEndWith("}}", "Meta refuses a variable at either end");
            template.Body.Length.Should().BeLessThan(1024);
            template.ButtonUrlPattern.Should().EndWith("{{1}}");
        }
    }

    [Theory]
    [InlineData("  מיזוג   השרון\n בע\"מ ", "מיזוג השרון בע\"מ")]
    [InlineData("", "-")]
    [InlineData(null, "-")]
    public void Parameters_AreOneTidyLine(string? value, string expected) => WhatsAppTemplates.Parameter(value).Should().Be(expected);

    [Fact]
    public void ALongParameter_IsCut() => WhatsAppTemplates.Parameter(new string('א', 100)).Should().HaveLength(60).And.EndWith("…");

    [Fact]
    public void ButtonSuffixes_PointAtTheConsoleOrTheApp()
    {
        var id = Guid.Parse("01940000-0000-7000-8000-000000000001");
        WhatsAppTemplates.ButtonSuffix(WhatsAppTemplates.Find("inquiry.new")!, "mizug", id).Should().Be($"mizug/inquiries/{id}");
        WhatsAppTemplates.ButtonSuffix(WhatsAppTemplates.Find("review.request")!, "mizug", id).Should().Be(id.ToString());
    }

    [Fact]
    public void TheCloudBody_FollowsMetasTemplateFormat()
    {
        var body = JsonSerializer.SerializeToElement(WhatsAppCloudSender.Body(
            new WhatsAppTemplateMessage("+972502345678", "promarket_inquiry_reply", "he", ["מיזוג השרון"], "abc")));
        body.GetProperty("messaging_product").GetString().Should().Be("whatsapp");
        body.GetProperty("to").GetString().Should().Be("972502345678");
        body.GetProperty("type").GetString().Should().Be("template");
        var template = body.GetProperty("template");
        template.GetProperty("name").GetString().Should().Be("promarket_inquiry_reply");
        template.GetProperty("language").GetProperty("code").GetString().Should().Be("he");
        var components = template.GetProperty("components");
        components[0].GetProperty("type").GetString().Should().Be("body");
        components[0].GetProperty("parameters")[0].GetProperty("text").GetString().Should().Be("מיזוג השרון");
        components[1].GetProperty("sub_type").GetString().Should().Be("url");
        components[1].GetProperty("parameters")[0].GetProperty("text").GetString().Should().Be("abc");
    }

    [Fact]
    public async Task TheCloudSender_WithoutConfiguration_SendsNothing()
    {
        using var http = new HttpClient(new RefusingHandler());
        using var sender = new WhatsAppCloudSender(http, WhatsAppCloudSettings.From(_ => null), _ => { });
        sender.IsAvailable.Should().BeFalse();
        (await sender.SendAsync(new WhatsAppTemplateMessage("+972502345678", "promarket_inquiry_new", "he", ["a", "b", "c"], null), CancellationToken.None))
            .Should().Be(new WhatsAppSendResult(WhatsAppSendOutcome.Failed, null, "not_configured"));
    }

    [Fact]
    public async Task TheLocalSender_LogsAMaskedNumberAndKeepsTheMessage()
    {
        var lines = new List<string>();
        var sender = new LocalWhatsAppSender(lines.Add);
        var result = await sender.SendAsync(new WhatsAppTemplateMessage("+972502345678", "promarket_inquiry_reply", "he", ["מיזוג השרון"], "id"), CancellationToken.None);
        result.Outcome.Should().Be(WhatsAppSendOutcome.Accepted);
        result.MessageId.Should().StartWith("wamid.local.");
        sender.Sent.Should().ContainSingle();
        lines.Should().ContainSingle().Which.Should().Contain("050-***-5678").And.Contain("תשובה לפנייה ממיזוג השרון").And.NotContain("2345678");
    }

    [Theory]
    [InlineData("cloud", null, null, "cloud", false)]
    [InlineData("cloud", "123", "/promarket/dev/whatsapp/token", "cloud", true)]
    [InlineData("local", null, null, "local", true)]
    [InlineData(null, null, null, "off", false)]
    [InlineData("yes", null, null, "off", false)]
    public void TheChannel_IsOffUnlessChosenAndConfigured(string? mode, string? phoneId, string? tokenParameter, string expectedMode, bool enabled)
    {
        string? Setting(string key) => key switch
        {
            "WHATSAPP_NOTIFICATIONS" => mode,
            "WHATSAPP_PHONE_NUMBER_ID" => phoneId,
            "WHATSAPP_ACCESS_TOKEN_PARAMETER" => tokenParameter,
            _ => null
        };
        WhatsAppChannelConfiguration.Mode(Setting).Should().Be(expectedMode);
        WhatsAppChannelConfiguration.Enabled(Setting).Should().Be(enabled);
    }

    [Theory]
    [InlineData("AWS_LAMBDA_FUNCTION_NAME", "promarket-dev-worker")]
    [InlineData("PROMARKET_ENVIRONMENT", "dev")]
    public void TheLocalSender_IsRefusedWhenDeployed(string key, string value)
    {
        var settings = new Dictionary<string, string> { ["WHATSAPP_NOTIFICATIONS"] = "local", [key] = value };
        string? Setting(string name) => settings.GetValueOrDefault(name);
        using var http = new HttpClient();
        var worker = () => WhatsAppChannelConfiguration.Create(Setting, http, _ => { });
        worker.Should().Throw<InvalidOperationException>();

        var configuration = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["WHATSAPP_NOTIFICATIONS"] = "local", [key] = value }).Build();
        var api = () => new ServiceCollection().AddWhatsAppChannel(configuration);
        api.Should().Throw<InvalidOperationException>();
    }

    [Fact]
    public void Signatures_AreCheckedOverTheRawBody()
    {
        var body = Encoding.UTF8.GetBytes("{\"entry\":[]}");
        var good = "sha256=" + Convert.ToHexStringLower(HMACSHA256.HashData(Encoding.UTF8.GetBytes("app-secret-for-tests"), body));
        WhatsAppWebhooks.SignatureValid(good, body, "app-secret-for-tests").Should().BeTrue();
        WhatsAppWebhooks.SignatureValid(good.ToUpperInvariant().Replace("SHA256=", "sha256=", StringComparison.Ordinal), body, "app-secret-for-tests").Should().BeTrue();
        WhatsAppWebhooks.SignatureValid(good, Encoding.UTF8.GetBytes("{\"entry\": []}"), "app-secret-for-tests").Should().BeFalse();
        WhatsAppWebhooks.SignatureValid(good, body, "another-secret").Should().BeFalse();
        WhatsAppWebhooks.SignatureValid(null, body, "app-secret-for-tests").Should().BeFalse();
        WhatsAppWebhooks.SignatureValid("sha256=zz", body, "app-secret-for-tests").Should().BeFalse();
        WhatsAppWebhooks.SignatureValid("sha1=" + good[7..], body, "app-secret-for-tests").Should().BeFalse();
    }

    [Fact]
    public void TheWebhookBody_YieldsStatusesAndStopAnswers()
    {
        const string json = """
            {"object":"whatsapp_business_account","entry":[{"id":"1","changes":[{"field":"messages","value":{
              "statuses":[{"id":"wamid.A","status":"delivered","recipient_id":"972502345678"},
                          {"id":"wamid.B","status":"failed","errors":[{"code":131026,"title":"Message undeliverable"}]}],
              "messages":[{"from":"972502345678","type":"text","text":{"body":" הסר "}},
                          {"from":"972527654321","type":"text","text":{"body":"תודה"}},
                          {"from":"972521111111","type":"button","button":{"text":"STOP"}}]}}]}]}
            """;
        var (statuses, stops) = WhatsAppWebhooks.Parse(Encoding.UTF8.GetBytes(json));
        statuses.Should().Equal(("wamid.A", "delivered", null), ("wamid.B", "failed", "131026"));
        stops.Should().Equal("+972502345678", "+972521111111");

        var bad = () => WhatsAppWebhooks.Parse(Encoding.UTF8.GetBytes("not json"));
        bad.Should().Throw<DomainRuleViolationException>().Which.Code.Should().Be("whatsapp.webhook_invalid");
        WhatsAppWebhooks.Parse(Encoding.UTF8.GetBytes("[1,2]")).Statuses.Should().BeEmpty();
    }

    [Theory]
    [InlineData("STOP", true)]
    [InlineData("stop.", true)]
    [InlineData("הסר", true)]
    [InlineData("עצור!", true)]
    [InlineData("please stop calling", false)]
    [InlineData(null, false)]
    public void StopWords_AreWholeAnswers(string? text, bool stop) => WhatsAppConsentText.IsStop(text).Should().Be(stop);

    private sealed class RefusingHandler : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.InternalServerError));
    }
}
