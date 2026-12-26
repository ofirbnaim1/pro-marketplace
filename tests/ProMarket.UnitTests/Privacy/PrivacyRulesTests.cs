using FluentAssertions;
using Npgsql;
using ProMarket.Platform.BuildingBlocks.Persistence;
using ProMarket.Platform.Modules.Marketplace.Application;
using ProMarket.Platform.Modules.Marketplace.Domain;
using ProMarket.Platform.Modules.Privacy.Application;
using Xunit;

namespace ProMarket.UnitTests.Privacy;

/// <summary>The privacy retention periods agree with the rules that read the same rows (task PRIV-1), and the local picture sweep.</summary>
public sealed class PrivacyRulesTests : IDisposable
{
    private readonly string root = Path.Combine(Path.GetTempPath(), $"promarket-sweep-{Guid.NewGuid():N}");

    public void Dispose()
    {
        if (Directory.Exists(root))
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void AnUnusedReviewLink_IsDeletedOnlyAfterTheDailyRunCouldIssueItAgain()
    {
        var policy = PrivacyRetentionPolicy.Default;

        // The daily run issues an inquiry's link at most AfterUnmarked + CatchUp after the inquiry; a link deleted
        // after that never makes the inquiry look as if it had none while it is still in the window.
        var earliestDeletion = ReviewRules.RequestLifetime + TimeSpan.FromDays(policy.UnusedReviewLinkDaysAfterExpiry);
        earliestDeletion.Should().BeGreaterThan(InquiryReviewRequests.CatchUp);
        TimeSpan.FromDays(policy.UsedReviewLinkDays).Should().BeGreaterThan(ReviewRules.ReviewInterval, "the 90-day rule reads the phone hash of used links");
        policy.InquiryChatMonths.Should().Be(24, "docs/56 section 4 and the privacy policy promise 24 months");
        policy.PhoneChallengeHours.Should().Be(24, "docs/56 section 3.2 promises a day");
    }

    [Fact]
    public void TheReplacementTexts_FitTheInquiryDescriptionColumn()
    {
        CustomerErasure.ErasedText.Length.Should().BeInRange(10, 1500);
        PrivacyRetentionJob.RemovedText.Length.Should().BeInRange(10, 1500);
    }

    [Fact]
    public async Task TheLocalSweep_DeletesOldUnfinishedUploads_AndLeavesFreshFiles()
    {
        var oldUpload = Write("incoming/org/old-upload");
        File.SetLastWriteTimeUtc(oldUpload, DateTime.UtcNow.AddDays(-2));
        var freshUpload = Write("incoming/org/fresh-upload");
        var freshPicture = Write($"media/{Guid.NewGuid():D}/{Guid.CreateVersion7():D}/large.webp");

        // Nothing under media/ is old enough to ask the database about, so none is opened.
        var sweep = new LocalMediaOrphanSweep(new NoDatabase(), TimeProvider.System, root);
        (await sweep.RunAsync(CancellationToken.None)).Should().Be(1);

        File.Exists(oldUpload).Should().BeFalse();
        File.Exists(oldUpload + ".type").Should().BeFalse();
        File.Exists(freshUpload).Should().BeTrue();
        File.Exists(freshPicture).Should().BeTrue();
    }

    [Fact]
    public async Task TheLocalSweep_WithoutItsFolder_DoesNothing()
    {
        var sweep = new LocalMediaOrphanSweep(new NoDatabase(), TimeProvider.System, Path.Combine(root, "missing"));
        (await sweep.RunAsync(CancellationToken.None)).Should().Be(0);
    }

    private string Write(string key)
    {
        var path = Path.Combine(root, key.Replace('/', Path.DirectorySeparatorChar));
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllBytes(path, [1, 2, 3]);
        File.WriteAllText(path + ".type", "image/webp");
        return path;
    }

    private sealed class NoDatabase : IDataSourceProvider
    {
        public ValueTask<NpgsqlDataSource> GetAsync(DatabaseRole role, CancellationToken cancellationToken) =>
            throw new InvalidOperationException("The sweep must not open the database here.");
    }
}
