using FluentAssertions;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.Modules.Notifications.Domain;
using Xunit;

namespace ProMarket.UnitTests.Notifications;

/// <summary>Templates of docs/30 section 6 and section 13 step 7: the closed variables, rendering as text, push cut.</summary>
public sealed class NotificationTemplatesTests
{
    private static readonly TemplatedKind Promoted = TemplateCatalog.Find("inquiry.reply")!;

    [Fact]
    public void Catalog_HasTheInquiryAndReviewKinds_AndNoneForTheBusinessText()
    {
        TemplateCatalog.Kinds.Select(k => k.Kind).Should().BeEquivalentTo(
            "inquiry.new", "inquiry.message", "inquiry.reply", "review.request", "business.paused",
            "complaint.new", "complaint.answered", "complaint.closed", "complaint.decided",
            "business.licence_decided", "business.licence_expiring", "business.licence_expired");
        TemplateCatalog.Kinds.Should().OnlyContain(k => k.Group == NotificationGroups.Bookings);
        TemplateCatalog.Find("studio.announcement").Should().BeNull();
        TemplateCatalog.Find("review.request")!.Variables.Should().BeEquivalentTo("person.firstName", "studio.name", "link.preferences");
    }

    [Fact]
    public void EveryDefault_UsesOnlyItsKindsVariables_AndRendersOnTheSampleValues()
    {
        foreach (var kind in TemplateCatalog.Kinds)
        {
            foreach (var channel in TemplateCatalog.Channels)
            {
                var words = TemplateCatalog.Default(kind, channel);
                FluentActions.Invoking(() => TemplateText.Validate(kind, words, channel)).Should().NotThrow(kind.Kind);
                TemplateText.RenderPush(words, TemplateCatalog.SampleValues).Body.Should().NotContain("{{");
            }
        }
    }

    [Fact]
    public void AnUnknownVariable_IsRefused_WithTheFieldAndTheVariable()
    {
        var act = () => TemplateText.Validate(Promoted, new("שלום {{person.firstName}}", "נשארו {{pass.entriesLeft}}"), "inbox");

        var error = act.Should().Throw<DomainRuleViolationException>().Which;
        error.Kind.Should().Be(ViolationKind.Validation);
        error.Code.Should().Be("template.unknown_variable");
        error.Field.Should().Be("inbox.body");
        error.Extensions!["variable"].Should().Be("pass.entriesLeft");
    }

    [Theory]
    [InlineData("", "גוף", "push.subject")]
    [InlineData("שורה\nשנייה", "גוף", "push.subject")]
    [InlineData("כותרת", " ", "push.body")]
    public void AnEmptyOrMultiLineText_IsInvalid(string subject, string body, string field)
    {
        var act = () => TemplateText.Validate(Promoted, new(subject, body), "push");

        var error = act.Should().Throw<DomainRuleViolationException>().Which;
        error.Code.Should().Be("template.invalid");
        error.Field.Should().Be(field);
    }

    [Fact]
    public void TooLongTexts_AreInvalid()
    {
        FluentActions.Invoking(() => TemplateText.Validate(Promoted, new(new string('א', 121), "גוף"), "inbox"))
            .Should().Throw<DomainRuleViolationException>().Which.Field.Should().Be("inbox.subject");
        FluentActions.Invoking(() => TemplateText.Validate(Promoted, new("כותרת", new string('א', 2001)), "inbox"))
            .Should().Throw<DomainRuleViolationException>().Which.Field.Should().Be("inbox.body");
    }

    [Fact]
    public void Values_GoInAsText_SoANameCannotBoldOrLink()
    {
        var values = new Dictionary<string, string> { ["person.firstName"] = "**[דנה](https://evil.example)**", ["studio.name"] = "סטודיו" };

        var inbox = TemplateText.RenderInbox(new("שלום {{ person.firstName }}", "**{{person.firstName}}**, ברוכה הבאה ל{{studio.name}}."), values);

        inbox.Subject.Should().Be("שלום **[דנה](https://evil.example)**", "the subject is plain text");
        inbox.Body.Should().Be(@"**\*\*\[דנה\]\(https://evil.example\)\*\***, ברוכה הבאה לסטודיו.");
    }

    [Fact]
    public void Push_IsTheFirstParagraph_WithoutMarkup_CutAt120()
    {
        var words = new TemplateWords("התשובה מחכה", "**{{studio.name}}** [בעמוד ההעדפות]({{link.preferences}})\n\nפסקה שנייה");
        var values = new Dictionary<string, string> { ["studio.name"] = "אינסטלציה כהן", ["link.preferences"] = "/me/notifications" };

        TemplateText.RenderPush(words, values).Should().Be(new TemplateWords("התשובה מחכה", "אינסטלציה כהן בעמוד ההעדפות"));

        var longBody = TemplateText.RenderPush(new("כותרת", new string('א', 200)), values).Body;
        longBody.Should().HaveLength(120).And.EndWith("…");

        var emoji = TemplateText.RenderPush(new("כותרת", string.Concat(Enumerable.Repeat("🏃", 130))), values).Body;
        emoji.Should().Be(string.Concat(string.Concat(Enumerable.Repeat("🏃", 119)), "…"), "an emoji is never split into a lone surrogate");
    }

    [Fact]
    public void AMissingValue_RendersEmpty()
    {
        TemplateText.RenderInbox(new("בחדר {{studio.name}}", "גוף"), new Dictionary<string, string>()).Subject.Should().Be("בחדר");
    }
}
