using System.Text;
using FluentAssertions;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.Modules.Billing.Providers;
using Xunit;

namespace ProMarket.UnitTests.Billing;

/// <summary>The payment provider adapter (docs/53 section 5, decision D-4): the fake provider and the disabled real ones.</summary>
public sealed class PaymentProviderTests
{
    private static readonly FakePaymentProvider Fake = new(Encoding.UTF8.GetBytes("unit-test-fake-provider-key"));

    [Fact]
    public async Task TheFakePage_IsAConsolePath_WithAnUnguessableToken()
    {
        var page = await Fake.CreateCheckoutAsync(new CheckoutRequest(Guid.CreateVersion7(), Guid.CreateVersion7(), "מיזוג השרון", "pro", "מקצועי", 6900, "ILS", "/o/x/billing"), CancellationToken.None);
        var other = await Fake.CreateCheckoutAsync(new CheckoutRequest(Guid.CreateVersion7(), Guid.CreateVersion7(), "מיזוג השרון", "pro", "מקצועי", 6900, "ILS", "/o/x/billing"), CancellationToken.None);

        page.RedirectUrl.Should().Be($"/pay/fake/{page.ProviderSessionRef}");
        page.ProviderSessionRef.Length.Should().BeGreaterThanOrEqualTo(32);
        page.ProviderSessionRef.Should().NotBe(other.ProviderSessionRef);
    }

    [Fact]
    public void ASignedOutcome_ParsesBack_AndAnyChangeIsRefused()
    {
        var (body, signature) = Fake.CheckoutOutcome("session-ref-0123456789", "succeeded", declineRenewals: false, 6900);

        var parsed = Fake.ParseWebhook(new Dictionary<string, string> { [FakePaymentProvider.SignatureHeader] = signature }, body);
        parsed.Type.Should().Be(BillingEventTypes.CheckoutCompleted);
        parsed.SessionRef.Should().Be("session-ref-0123456789");
        parsed.CardLast4.Should().Be("4242");
        parsed.PaymentMethodRef.Should().StartWith(FakePaymentProvider.ApprovePrefix);
        parsed.AmountMinor.Should().Be(6900);

        var tampered = () => Fake.ParseWebhook(new Dictionary<string, string> { [FakePaymentProvider.SignatureHeader] = signature }, body.Replace("6900", "1", StringComparison.Ordinal));
        tampered.Should().Throw<WebhookRejectedException>().WithMessage("signature.invalid");
        var unsigned = () => Fake.ParseWebhook(new Dictionary<string, string>(), body);
        unsigned.Should().Throw<WebhookRejectedException>().WithMessage("signature.missing");
        var otherKey = () => new FakePaymentProvider(Encoding.UTF8.GetBytes("another-key-another-key")).ParseWebhook(new Dictionary<string, string> { [FakePaymentProvider.SignatureHeader] = signature }, body);
        otherKey.Should().Throw<WebhookRejectedException>();
    }

    [Fact]
    public async Task Renewals_FailOnTheDeclineCard_AndSucceedOtherwise()
    {
        var ok = await Fake.ChargeAsync(new ChargeRequest(Guid.CreateVersion7(), FakePaymentProvider.ApprovePrefix + "abc", 6900, "ILS", "k1", "renewal"), CancellationToken.None);
        var declined = await Fake.ChargeAsync(new ChargeRequest(Guid.CreateVersion7(), FakePaymentProvider.DeclinePrefix + "abc", 6900, "ILS", "k2", "renewal"), CancellationToken.None);

        ok.Succeeded.Should().BeTrue();
        ok.PaymentRef.Should().StartWith("fake_pay_");
        ok.DocumentNumber.Should().StartWith("FAKE-");
        declined.Succeeded.Should().BeFalse();
        declined.FailureCode.Should().Be("card_declined");
    }

    [Theory]
    [InlineData(null, null, "fake")]
    [InlineData("dev", null, "fake")]
    [InlineData("prod", null, null)]
    [InlineData("dev", "manual", null)]
    [InlineData("dev", "grow", null)]
    [InlineData("dev", "payplus", null)]
    public void Configuration_PicksTheActiveProvider_AndNeverARealOneYet(string? environment, string? configured, string? expected)
    {
        var settings = new Dictionary<string, string?> { ["PROMARKET_ENVIRONMENT"] = environment, ["PROMARKET_PAYMENT_PROVIDER"] = configured };

        var providers = PaymentProviders.FromConfiguration(key => settings.GetValueOrDefault(key));

        providers.Active?.Key.Should().Be(expected);
        if (expected is null)
        {
            providers.Active.Should().BeNull();
        }

        providers.Find("grow").Should().BeNull("Grow is written but disabled until D-4");
        providers.Find("payplus").Should().BeNull("PayPlus is written but disabled until D-4");
    }

    [Theory]
    [InlineData("prod", null)]
    [InlineData("stg", null)]
    [InlineData(null, "my-function")]
    public void TheFakeProvider_StopsStartup_OutsideDevelopment(string? environment, string? lambda)
    {
        // SEC-1 F-2: the fake hosted page is anonymous, so a checkout link would mark a real subscription paid.
        var settings = new Dictionary<string, string?>
        {
            ["PROMARKET_ENVIRONMENT"] = environment,
            ["AWS_LAMBDA_FUNCTION_NAME"] = lambda,
            ["PROMARKET_PAYMENT_PROVIDER"] = "fake"
        };

        var build = () => PaymentProviders.FromConfiguration(key => settings.GetValueOrDefault(key));

        build.Should().Throw<InvalidOperationException>().WithMessage("*fake*");
    }

    [Fact]
    public async Task TheRealProviders_RefuseToRun()
    {
        IPaymentProvider[] real = [new GrowPaymentProvider(), new PayPlusPaymentProvider()];
        foreach (var provider in real)
        {
            provider.Enabled.Should().BeFalse();
            var checkout = () => provider.CreateCheckoutAsync(new CheckoutRequest(Guid.Empty, Guid.Empty, "b", "pro", "p", 1, "ILS", "/"), CancellationToken.None);
            (await checkout.Should().ThrowAsync<DomainRuleViolationException>()).Which.Code.Should().Be("billing.provider_unavailable");
            var webhook = () => provider.ParseWebhook(new Dictionary<string, string>(), "{}");
            webhook.Should().Throw<WebhookRejectedException>();
        }
    }
}
