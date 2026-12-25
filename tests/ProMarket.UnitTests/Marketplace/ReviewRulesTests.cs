using System.Security.Cryptography;
using System.Text;
using FluentAssertions;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.Modules.Marketplace.Domain;
using ProMarket.Platform.Modules.Marketplace.Infrastructure;
using Xunit;

namespace ProMarket.UnitTests.Marketplace;

/// <summary>The rules of reviews, review requests and verification numbers (docs/55, task M-8).</summary>
public sealed class ReviewRulesTests
{
    [Theory]
    [InlineData("050-111-2233", "+972501112233")]
    [InlineData("0501112233", "+972501112233")]
    [InlineData("+972 50 111 2233", "+972501112233")]
    [InlineData("972501112233", "+972501112233")]
    [InlineData("(09) 765-4321", "+97297654321")]
    public void Phone_IsE164(string input, string expected) => ReviewRules.Phone(input).Should().Be(expected);

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("12")]
    [InlineData("050-111-223a")]
    [InlineData("0001112233")]
    [InlineData("05011122334455")]
    public void Phone_RefusesWhatIsNotAnIsraeliNumber(string? input)
    {
        var act = () => ReviewRules.Phone(input);
        act.Should().Throw<DomainRuleViolationException>().Which.Code.Should().Be("phone.invalid");
    }

    [Fact]
    public void PhoneHash_IsKeyedByTheServerPepper_AndTheBusiness()
    {
        var pepper = RandomNumberGenerator.GetBytes(32);
        var other = RandomNumberGenerator.GetBytes(32);
        var a = Guid.CreateVersion7();
        var b = Guid.CreateVersion7();
        ReviewRules.PhoneHash(pepper, a, "+972501112233").Should().Equal(ReviewRules.PhoneHash(pepper, a, "+972501112233"));
        ReviewRules.PhoneHash(pepper, a, "+972501112233").Should().NotEqual(ReviewRules.PhoneHash(pepper, b, "+972501112233"));
        // SEC-1 F-7: knowing the business id is not enough to search the hashes.
        ReviewRules.PhoneHash(pepper, a, "+972501112233").Should().NotEqual(ReviewRules.PhoneHash(other, a, "+972501112233"));
        ReviewRules.PhoneHash(pepper, a, "+972501112233").Should().NotEqual(HMACSHA256.HashData(a.ToByteArray(), Encoding.UTF8.GetBytes("+972501112233")));
    }

    [Fact]
    public async Task ThePepper_HasAFixedValue_OnlyInDevelopment()
    {
        using var local = new ReviewPhonePepper(_ => null, development: true);
        using var again = new ReviewPhonePepper(_ => null, development: true);
        using var deployed = new ReviewPhonePepper(_ => null, development: false);
        using var deployedInline = new ReviewPhonePepper(name => name == ReviewPhonePepper.InlineSetting ? Convert.ToBase64String(new byte[32]) : null, development: false);
        var inline = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
        using var configured = new ReviewPhonePepper(name => name == ReviewPhonePepper.InlineSetting ? inline : null, development: true);

        (await local.GetAsync(CancellationToken.None)).Should().Equal(await again.GetAsync(CancellationToken.None)).And.HaveCount(32);
        (await configured.GetAsync(CancellationToken.None)).Should().Equal(Convert.FromBase64String(inline));
        (await deployed.GetAsync(CancellationToken.None)).Should().BeNull();
        (await deployedInline.GetAsync(CancellationToken.None)).Should().BeNull("an inline value is for local runs and tests only");
        var act = () => deployed.RequireAsync(CancellationToken.None);
        (await act.Should().ThrowAsync<DomainRuleViolationException>()).Which.Code.Should().Be("review_request.unavailable");
    }

    [Theory]
    [InlineData("דנה כהן", "דנה כ׳")]
    [InlineData("  משה  בן  דוד ", "משה ד׳")]
    [InlineData("רינה", "רינה")]
    [InlineData("Dana Levi", "Dana L׳")]
    [InlineData("   ", null)]
    [InlineData(null, null)]
    public void PublicName_IsAFirstNameAndAnInitial(string? displayName, string? expected) =>
        ReviewRules.PublicName(displayName).Should().Be(expected);

    [Fact]
    public void Scores_AreOneToFive_AndTheOverallIsTheirMean()
    {
        ReviewRules.Scores(5, 4, 5, 4).Overall.Should().Be(4.5m);
        ReviewRules.Scores(1, 2, 2, 2).Overall.Should().Be(1.75m);
        var act = () => ReviewRules.Scores(5, 0, 5, 5);
        act.Should().Throw<DomainRuleViolationException>().Which.Field.Should().Be("scorePrice");
        var missing = () => ReviewRules.Scores(5, 5, null, 5);
        missing.Should().Throw<DomainRuleViolationException>().Which.Code.Should().Be("review.score_invalid");
    }

    [Fact]
    public void TextReplyNoteAndReason_AreTrimmedAndLimited()
    {
        ReviewRules.Text("  טוב  ").Should().Be("טוב");
        ReviewRules.Text("   ").Should().BeNull();
        ((Action)(() => ReviewRules.Text(new string('א', 2001)))).Should().Throw<DomainRuleViolationException>().Which.Code.Should().Be("review.text_too_long");
        ((Action)(() => ReviewRules.Reply(" "))).Should().Throw<DomainRuleViolationException>().Which.Code.Should().Be("review.reply_required");
        ((Action)(() => ReviewRules.Reason("spam"))).Should().Throw<DomainRuleViolationException>().Which.Code.Should().Be("review.reason_invalid");
        ReviewRules.Reason("personal_data").Should().Be("personal_data");
    }

    [Fact]
    public void VerificationNumbers_AreDigitsOnly()
    {
        ReviewRules.RegistrationNumber("51-234567-8").Should().Be("512345678");
        ((Action)(() => ReviewRules.RegistrationNumber(""))).Should().Throw<DomainRuleViolationException>().Which.Code.Should().Be("verification.registration_required");
        ((Action)(() => ReviewRules.RegistrationNumber("1234"))).Should().Throw<DomainRuleViolationException>().Which.Code.Should().Be("verification.registration_invalid");
        ReviewRules.LicenceNumber(null).Should().BeNull();
        ReviewRules.LicenceNumber("40123").Should().Be("40123");
    }

    [Fact]
    public void Cipher_RoundTrips_AndFailsClosedInAnotherBusinessOrColumn()
    {
        var key = RandomNumberGenerator.GetBytes(32);
        var business = Guid.CreateVersion7();
        var stored = VerificationCipher.Encrypt(key, "512345678", business, "registration_number_enc", 1);

        VerificationCipher.Decrypt(key, stored, business, "registration_number_enc", 1).Should().Be("512345678");
        foreach (var open in new Func<string>[]
        {
            () => VerificationCipher.Decrypt(key, stored, Guid.CreateVersion7(), "registration_number_enc", 1),
            () => VerificationCipher.Decrypt(key, stored, business, "licence_number_enc", 1),
            () => VerificationCipher.Decrypt(RandomNumberGenerator.GetBytes(32), stored, business, "registration_number_enc", 1),
        })
        {
            open.Should().Throw<DomainRuleViolationException>().Which.Code.Should().Be("verification.key_unavailable");
        }
    }

    [Fact]
    public async Task DataKeys_UseTheConfiguredKey_ADevelopmentKeyOnlyLocally_AndFailClosedElsewhere()
    {
        var configured = RandomNumberGenerator.GetBytes(32);
        using var fromSetting = new VerificationDataKeys(name => name == "VERIFICATION_DATA_KEY_V1" ? Convert.ToBase64String(configured) : null);
        (await fromSetting.GetAsync(1, CancellationToken.None)).Should().Equal(configured);

        using var local = new VerificationDataKeys(_ => null);
        (await local.GetAsync(1, CancellationToken.None)).Should().HaveCount(32);

        using var deployed = new VerificationDataKeys(name => name == "PROMARKET_ENVIRONMENT" ? "prod" : null);
        var act = () => deployed.GetAsync(1, CancellationToken.None);
        (await act.Should().ThrowAsync<DomainRuleViolationException>()).Which.Code.Should().Be("verification.key_unavailable");
    }
}
