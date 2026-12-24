using System.Text.RegularExpressions;
using ProMarket.Platform.BuildingBlocks.Persistence;

namespace ProMarket.Platform.Modules.Marketing;

/// <summary>
/// Where a sign-up came from (docs/37 section 6, M-12): the `src` code of a link the studio handed out,
/// resolved inside the studio. A code that is malformed or unknown is ignored, never an error; a source is set once.
/// </summary>
public static partial class SourceLinks
{
    public static async Task<Guid?> FindAsync(UnitOfWork unitOfWork, Guid organizationId, string? code, CancellationToken cancellationToken)
    {
        if (code is null || !CodePattern().IsMatch(code))
        {
            return null;
        }

        await using var find = unitOfWork.Command("SELECT id FROM marketing.links WHERE organization_id = $1 AND code = $2", organizationId, code);
        return await find.ExecuteScalarAsync(cancellationToken) as Guid?;
    }

    [GeneratedRegex("^[a-z0-9]{6,10}$")]
    internal static partial Regex CodePattern();
}
