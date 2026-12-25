using ProMarket.Platform.BuildingBlocks.Persistence;

namespace ProMarket.Platform.Modules.Privacy.Application;

/// <summary>
/// Local development only (`MEDIA_LOCAL_DIRECTORY`, the API's file-system picture store): removes picture files nothing
/// points at any more, in the daily run. Deployed environments keep pictures in S3, where the bucket's lifecycle rule
/// expires `incoming/` after a day and the API deletes `media/` objects when it deletes a picture.
///
/// - `incoming/...`: an upload the API never finished reading, older than <see cref="Grace"/> (the S3 rule's day).
/// - `media/.../{mediaId}/...`: files of a picture whose row is gone, deleted or rejected, older than <see cref="Grace"/>
///   (so a picture being processed right now is never touched).
/// </summary>
public sealed class LocalMediaOrphanSweep(IDataSourceProvider dataSources, TimeProvider clock, string root)
{
    public static readonly TimeSpan Grace = TimeSpan.FromDays(1);

    private readonly string root = Path.GetFullPath(root);

    /// <summary>Deletes the orphans; returns how many files went (each picture's `.type` side file is not counted).</summary>
    public async Task<int> RunAsync(CancellationToken cancellationToken)
    {
        if (!Directory.Exists(root))
        {
            return 0;
        }

        var cutoff = clock.GetUtcNow() - Grace;
        var deleted = 0;
        foreach (var file in Files("incoming").Where(f => Old(f, cutoff)))
        {
            Delete(file);
            deleted++;
        }

        var candidates = new List<(string File, Guid MediaId)>();
        foreach (var file in Files("media"))
        {
            var folder = Path.GetFileName(Path.GetDirectoryName(file));
            if (Old(file, cutoff) && Guid.TryParseExact(folder, "D", out var mediaId))
            {
                candidates.Add((file, mediaId));
            }
        }

        if (candidates.Count == 0)
        {
            return deleted;
        }

        var live = new HashSet<Guid>();
        await using (var unitOfWork = await UnitOfWork.BeginAsync(dataSources, DatabaseRole.Platform, null, null, cancellationToken))
        {
            await using var command = unitOfWork.Command(
                "SELECT id FROM media.media_objects WHERE id = ANY($1) AND status NOT IN ('deleted', 'rejected')",
                candidates.Select(c => c.MediaId).Distinct().ToArray());
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken))
            {
                live.Add(reader.GetGuid(0));
            }
        }

        foreach (var (file, mediaId) in candidates)
        {
            if (!live.Contains(mediaId))
            {
                Delete(file);
                deleted++;
            }
        }

        return deleted;
    }

    /// <summary>The picture files under one top folder, without the `.type` side files.</summary>
    private List<string> Files(string top)
    {
        var folder = Path.Combine(root, top);
        return Directory.Exists(folder)
            ? Directory.EnumerateFiles(folder, "*", SearchOption.AllDirectories).Where(f => !f.EndsWith(".type", StringComparison.Ordinal)).ToList()
            : [];
    }

    private static bool Old(string file, DateTimeOffset cutoff) => File.GetLastWriteTimeUtc(file) <= cutoff.UtcDateTime;

    private static void Delete(string file)
    {
        File.Delete(file);
        File.Delete(file + ".type");
    }
}
