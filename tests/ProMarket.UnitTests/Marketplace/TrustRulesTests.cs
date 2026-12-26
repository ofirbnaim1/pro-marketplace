using FluentAssertions;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.Modules.Marketplace.Domain;
using Xunit;

namespace ProMarket.UnitTests.Marketplace;

/// <summary>Task TRUST-1 (docs/55 sections 9 and 10): the complaint and licence rules, without a database.</summary>
public sealed class TrustRulesTests
{
    [Fact]
    public void WorkingDays_AreSundayToThursday_AndFridayAndSaturdayAreSkipped()
    {
        // Thursday 2026-12-24 + 1 working day = Sunday 2026-12-27; + 3 = Tuesday 2026-12-29.
        var thursday = new DateTimeOffset(2026, 12, 24, 10, 0, 0, TimeSpan.Zero);
        ComplaintRules.AddWorkingDays(thursday, 1).DayOfWeek.Should().Be(DayOfWeek.Sunday);
        ComplaintRules.AddWorkingDays(thursday, 3).DayOfWeek.Should().Be(DayOfWeek.Tuesday);
        ComplaintRules.IsWorkingDay(DayOfWeek.Friday).Should().BeFalse();
        ComplaintRules.IsWorkingDay(DayOfWeek.Sunday).Should().BeTrue();
        ComplaintRules.AddWorkingDays(thursday, 7).Should().BeAfter(ComplaintRules.AddWorkingDays(thursday, 3));
    }

    [Fact]
    public void ADescription_IsTrimmed_AndMustBe10To1500Characters_WithAKnownCategory()
    {
        var clean = ComplaintRules.Complaint("no_show", "  הטכנאי לא הגיע בזמן  ", null);
        clean.Description.Should().Be("הטכנאי לא הגיע בזמן");
        Code(() => ComplaintRules.Complaint("bogus", "הטכנאי לא הגיע בזמן", null)).Should().Be("complaint.category_invalid");
        Code(() => ComplaintRules.Complaint("other", "קצר", null)).Should().Be("complaint.description_too_short");
        Code(() => ComplaintRules.Complaint("other", new string('א', 1501), null)).Should().Be("complaint.description_too_long");
    }

    [Fact]
    public void Photos_AreAtMostFive_EachOnce()
    {
        var six = Enumerable.Range(0, 6).Select(_ => Guid.NewGuid()).ToList();
        Code(() => ComplaintRules.Complaint("other", "תיאור מספיק ארוך", six)).Should().Be("complaint.too_many_photos");
        var once = Guid.NewGuid();
        Code(() => ComplaintRules.Complaint("other", "תיאור מספיק ארוך", [once, once])).Should().Be("complaint.photo_invalid");
    }

    [Fact]
    public void AnOutcome_IsOneOfFive_AndTheNoteIs5To500Characters()
    {
        foreach (var outcome in new[] { "resolved", "unfounded", "referred", "warning", "suspension" })
        {
            ComplaintRules.Outcome(outcome).Should().Be(outcome);
        }

        Code(() => ComplaintRules.Outcome("ban")).Should().Be("complaint.outcome_invalid");
        Code(() => ComplaintRules.Note("x")).Should().Be("complaint.note_length");
        ComplaintRules.Note("  הנושא נפתר  ").Should().Be("הנושא נפתר");
    }

    [Fact]
    public void ALicenceNumber_Is3To20LettersDigitsOrDashes_AndIsMaskedExceptTheLastThree()
    {
        LicenceRules.Number(" 40 123 ").Should().Be("40123");
        Code(() => LicenceRules.Number("12")).Should().Be("licence.number_invalid");
        Code(() => LicenceRules.Number("12*45")).Should().Be("licence.number_invalid");
        Code(() => LicenceRules.Number(" ")).Should().Be("licence.number_required");
        LicenceRules.Masked("40123").Should().Be("••123");
    }

    [Fact]
    public void ALicence_NeedsAFutureExpiry_AndAnExpiredOrTooFarOneIsRefused()
    {
        var today = new DateOnly(2026, 12, 25);
        var clean = LicenceRules.Licence(Guid.NewGuid(), " רישיון חשמלאי ", "40123", " דנה כהן ", today.AddDays(30), null, today);
        clean.LicenceType.Should().Be("רישיון חשמלאי");
        Code(() => LicenceRules.Licence(Guid.NewGuid(), "רישיון חשמלאי", "40123", "דנה כהן", today.AddDays(-1), null, today)).Should().Be("licence.expired");
        Code(() => LicenceRules.Licence(Guid.NewGuid(), "רישיון חשמלאי", "40123", "דנה כהן", today.AddYears(40), null, today)).Should().Be("licence.expiry_too_far");
        Code(() => LicenceRules.Licence(Guid.NewGuid(), "רישיון חשמלאי", "40123", "דנה כהן", null, null, today)).Should().Be("licence.expiry_required");
        Code(() => LicenceRules.Licence(null, "רישיון חשמלאי", "40123", "דנה כהן", today.AddDays(5), null, today)).Should().Be("licence.trade_required");
        LicenceRules.BadgeLabel("רישיון חשמלאי").Should().Be("מורשה · רישיון חשמלאי");
    }

    private static string Code(Action action) =>
        action.Should().Throw<DomainRuleViolationException>().Which.Code;
}
