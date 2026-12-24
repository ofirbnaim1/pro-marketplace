using FluentAssertions;
using ProMarket.Platform.BuildingBlocks.Errors;
using ProMarket.Platform.Modules.Marketplace.Application;
using ProMarket.Platform.Modules.Marketplace.Domain;
using Xunit;

namespace ProMarket.UnitTests.Marketplace;

/// <summary>Ranking v1 (docs/54 section 4), the card summary, the free-text pattern and the keyset cursor (task M-3).</summary>
public sealed class DirectoryRankingTests
{
    private static readonly RankingFacts Bare = new(null, 0, null, HasAbout: false, PriceLineCount: 0, PictureCount: 1, DaysListed: 100);

    [Fact]
    public void ANewBusiness_WithNoReviewsOrReplies_GetsThePriorAndTheNeutralResponse()
    {
        DirectoryRanking.BayesianRating(Bare).Should().Be(DirectoryRanking.PriorRating / 5m);
        DirectoryRanking.ResponseScore(null).Should().Be(0.5m);
        DirectoryRanking.Score(Bare).Should().Be(Math.Round((0.84m * 0.6m) + (0.5m * 0.25m) + (1m / 18m * 0.15m), 6));
    }

    [Fact]
    public void Completeness_CountsAboutPricesAndUpToSixPictures()
    {
        DirectoryRanking.Completeness(Bare with { HasAbout = true, PriceLineCount = 2, PictureCount = 6 }).Should().Be(1m);
        DirectoryRanking.Completeness(Bare with { PictureCount = 40 }).Should().Be(1m / 3m);
        DirectoryRanking.Score(Bare with { HasAbout = true }).Should().BeGreaterThan(DirectoryRanking.Score(Bare));
    }

    [Fact]
    public void FewReviews_ArePulledTowardThePrior_ManyReviewsCountFully()
    {
        var oneFive = DirectoryRanking.BayesianRating(Bare with { RatingAverage = 5m, RatingCount = 1 });
        var manyFive = DirectoryRanking.BayesianRating(Bare with { RatingAverage = 5m, RatingCount = 200 });
        oneFive.Should().BeLessThan(manyFive);
        manyFive.Should().BeGreaterThan(0.98m);
        DirectoryRanking.BayesianRating(Bare with { RatingAverage = 2m, RatingCount = 50 }).Should().BeLessThan(DirectoryRanking.BayesianRating(Bare));
    }

    [Fact]
    public void FasterReplies_AndNewcomers_RankHigher()
    {
        DirectoryRanking.ResponseScore(0).Should().Be(1m);
        DirectoryRanking.ResponseScore(60).Should().Be(0.5m);
        DirectoryRanking.Score(Bare with { ResponseMinutesP50 = 10 }).Should().BeGreaterThan(DirectoryRanking.Score(Bare with { ResponseMinutesP50 = 600 }));
        DirectoryRanking.Score(Bare with { DaysListed = 3 }).Should().Be(DirectoryRanking.Score(Bare) + 0.05m);
    }

    [Theory]
    [InlineData(null, null)]
    [InlineData("   ", null)]
    [InlineData(" מזגנים \n בשרון ", "מזגנים בשרון")]
    public void Summary_FoldsWhitespace(string? about, string? expected) => DirectoryIndex.Summary(about).Should().Be(expected);

    [Fact]
    public void Summary_CutsALongTextAtAWord()
    {
        var summary = DirectoryIndex.Summary(string.Join(' ', Enumerable.Repeat("מזגנים", 60)))!;
        summary.Length.Should().BeLessThanOrEqualTo(DirectoryIndex.SummaryLength + 1);
        summary.Should().EndWith("מזגנים…");
    }

    [Theory]
    [InlineData(null, null)]
    [InlineData("  ", null)]
    [InlineData(" מזגן ", "%מזגן%")]
    [InlineData("50%_off\\", "%50\\%\\_off\\\\%")]
    public void Pattern_EscapesWildcards(string? text, string? expected) => PublicDirectory.Pattern(text).Should().Be(expected);

    [Fact]
    public void Pattern_RefusesALongText()
    {
        var act = () => PublicDirectory.Pattern(new string('א', 61));
        act.Should().Throw<DomainRuleViolationException>().Which.Code.Should().Be("directory.text_too_long");
    }

    [Fact]
    public void Cursor_RoundTrips_AndRejectsGarbage()
    {
        DirectoryCursor.Decode(DirectoryCursor.Encode(0.712345m, "mizug-alon")).Should().Be((0.712345m, "mizug-alon"));
        foreach (var bad in new[] { "not a cursor", "@@@", DirectoryCursor.Encode(1m, "x")[..2] })
        {
            var act = () => DirectoryCursor.Decode(bad);
            act.Should().Throw<DomainRuleViolationException>().Which.Code.Should().Be("directory.cursor_invalid");
        }
    }
}
