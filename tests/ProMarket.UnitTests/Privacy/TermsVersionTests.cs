using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using FluentAssertions;
using ProMarket.Platform.Modules.Privacy.Application;
using Xunit;

namespace ProMarket.UnitTests.Privacy;

/// <summary>
/// The version the API records acceptances against (task LEGAL-1) is the embedded `docs/legal/terms-version.json`, and
/// its hash is the SHA-256 of the two Hebrew texts the apps show, computed the way `packages/legal` computes it.
/// </summary>
public sealed class TermsVersionTests
{
    [Fact]
    public void TheEmbeddedVersion_IsWellFormed()
    {
        var current = TermsVersion.Current;
        current.Version.Should().MatchRegex("^[a-z0-9._-]{1,40}$");
        current.ContentHash.Should().MatchRegex("^[0-9a-f]{64}$");
        DateOnly.TryParseExact(current.EffectiveDate, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _).Should().BeTrue();
    }

    [Fact]
    public void TheHash_IsTheHashOfTheTextsInDocsLegal()
    {
        var legal = Path.Combine(RepositoryRoot(), "docs", "legal");
        var all = new StringBuilder();
        foreach (var (key, file) in new[] { ("terms", "terms-of-use.he.md"), ("privacy", "privacy-policy.he.md") })
        {
            all.Append(key).Append('\n').Append(File.ReadAllText(Path.Combine(legal, file)).Replace("\r\n", "\n")).Append('\n');
        }

        Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(all.ToString()))).Should().Be(
            TermsVersion.Current.ContentHash,
            "a text changed: set a new version in docs/legal/terms-version.json and run `pnpm --filter @promarket/legal generate`");
    }

    private static string RepositoryRoot()
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
        {
            if (File.Exists(Path.Combine(dir.FullName, "ProMarket.sln")))
            {
                return dir.FullName;
            }
        }

        throw new InvalidOperationException("The repository root was not found.");
    }
}
