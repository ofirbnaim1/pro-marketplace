using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using Microsoft.IdentityModel.Tokens;
using ProMarket.Api.ErrorHandling;
using ProMarket.Platform.Modules.Media;

namespace ProMarket.Api.LocalDevelopment;

/// <summary>
/// Local development only (<see cref="LocalDevelopmentMode"/>, `MEDIA_LOCAL_DIRECTORY`): pictures in a folder instead
/// of S3. The upload form and the picture links point at the API itself (`/local-media/*`), signed with an HMAC key
/// made at startup, so they behave like presigned S3 URLs: one key, one content type, a size limit and an expiry.
/// A picture that was never uploaded (the demo seed's media rows have no bytes) is served as a generated placeholder,
/// so the local screens look like a real directory instead of broken images.
/// </summary>
public sealed class LocalFileMediaStore(string root, Uri publicBase) : IMediaStore
{
    public const string RoutePrefix = "/local-media";

    private readonly byte[] signingKey = RandomNumberGenerator.GetBytes(32);
    private readonly string root = Path.GetFullPath(root);

    public bool Available => true;

    public PresignedForm PresignPost(string key, string contentType, long maxBytes, TimeSpan lifetime)
    {
        var expires = DateTimeOffset.UtcNow.Add(lifetime).ToUnixTimeSeconds().ToString(CultureInfo.InvariantCulture);
        var max = maxBytes.ToString(CultureInfo.InvariantCulture);
        return new PresignedForm(
            new Uri(publicBase, $"{RoutePrefix.TrimStart('/')}/upload"),
            new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["key"] = key,
                ["Content-Type"] = contentType,
                ["x-max-bytes"] = max,
                ["x-expires"] = expires,
                ["x-signature"] = Sign($"post\n{key}\n{contentType}\n{max}\n{expires}")
            });
    }

    public Uri PresignGet(string key, TimeSpan lifetime)
    {
        var expires = DateTimeOffset.UtcNow.Add(lifetime).ToUnixTimeSeconds().ToString(CultureInfo.InvariantCulture);
        return new Uri(publicBase, $"{RoutePrefix.TrimStart('/')}/files/{key}?expires={expires}&signature={Sign($"get\n{key}\n{expires}")}");
    }

    public async Task<byte[]?> ReadAsync(string key, int maxBytes, CancellationToken cancellationToken)
    {
        var path = PathOf(key);
        if (!File.Exists(path) || new FileInfo(path).Length > maxBytes)
        {
            return null;
        }

        return await File.ReadAllBytesAsync(path, cancellationToken);
    }

    public async Task WriteAsync(string key, byte[] bytes, string contentType, CancellationToken cancellationToken)
    {
        var path = PathOf(key);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        await File.WriteAllBytesAsync(path, bytes, cancellationToken);
        await File.WriteAllTextAsync(path + ".type", contentType, cancellationToken);
    }

    public Task DeleteAsync(IReadOnlyList<string> keys, CancellationToken cancellationToken)
    {
        foreach (var key in keys)
        {
            File.Delete(PathOf(key));
            File.Delete(PathOf(key) + ".type");
        }

        return Task.CompletedTask;
    }

    /// <summary>Maps the upload and download routes when this store is the API's.</summary>
    public static IEndpointRouteBuilder MapLocalMedia(IEndpointRouteBuilder endpoints)
    {
        if (endpoints.ServiceProvider.GetRequiredService<IMediaStore>() is not LocalFileMediaStore store)
        {
            return endpoints;
        }

        var group = endpoints.MapGroup(RoutePrefix).AllowAnonymous().ExcludeFromDescription();

        // The apps post the form from their own origin (a "simple" multipart request, no preflight), so the answer
        // must allow any origin for the app to read its status.
        group.MapPost("/upload", async (HttpContext context) =>
        {
            context.Response.Headers.AccessControlAllowOrigin = "*";
            var form = await context.Request.ReadFormAsync(context.RequestAborted);
            var key = form["key"].ToString();
            var contentType = form["Content-Type"].ToString();
            var max = form["x-max-bytes"].ToString();
            var expires = form["x-expires"].ToString();
            var file = form.Files["file"];
            if (!store.Valid($"post\n{key}\n{contentType}\n{max}\n{expires}", form["x-signature"].ToString(), expires))
            {
                return Results.StatusCode(StatusCodes.Status403Forbidden);
            }

            if (file is null || file.Length < 1)
            {
                return Problems.Result(context, StatusCodes.Status400BadRequest, "media.empty", "The file is empty. Choose a picture.");
            }

            if (file.Length > long.Parse(max, CultureInfo.InvariantCulture))
            {
                // S3's own words for a file over the policy's size, which the apps read (docs/33 section 6).
                return Results.Content("<Error><Code>EntityTooLarge</Code></Error>", "application/xml", statusCode: StatusCodes.Status400BadRequest);
            }

            using var buffer = new MemoryStream();
            await file.CopyToAsync(buffer, context.RequestAborted);
            await store.WriteAsync(key, buffer.ToArray(), contentType, context.RequestAborted);
            return Results.NoContent();
        }).DisableAntiforgery();

        group.MapGet("/files/{**key}", async (HttpContext context, string key) =>
        {
            var expires = context.Request.Query["expires"].ToString();
            if (!store.Valid($"get\n{key}\n{expires}", context.Request.Query["signature"].ToString(), expires))
            {
                return Results.StatusCode(StatusCodes.Status403Forbidden);
            }

            context.Response.Headers.CacheControl = "private, max-age=21600";
            var path = store.PathOf(key);
            if (!File.Exists(path))
            {
                return Results.Content(Placeholder(key), "image/svg+xml");
            }

            var type = File.Exists(path + ".type") ? await File.ReadAllTextAsync(path + ".type", context.RequestAborted) : "application/octet-stream";
            return Results.File(path, type);
        });

        return endpoints;
    }

    private bool Valid(string payload, string signature, string expires) =>
        long.TryParse(expires, NumberStyles.Integer, CultureInfo.InvariantCulture, out var seconds)
        && DateTimeOffset.FromUnixTimeSeconds(seconds) > DateTimeOffset.UtcNow
        && CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(Sign(payload)), Encoding.ASCII.GetBytes(signature));

    private string Sign(string payload) => Base64UrlEncoder.Encode(HMACSHA256.HashData(signingKey, Encoding.UTF8.GetBytes(payload)));

    /// <summary>The file of a key, refusing anything that would leave the root folder.</summary>
    private string PathOf(string key)
    {
        var path = Path.GetFullPath(Path.Combine(root, key.Replace('/', Path.DirectorySeparatorChar)));
        if (!path.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.Ordinal))
        {
            throw new ArgumentException("The key leaves the media folder.", nameof(key));
        }

        return path;
    }

    /// <summary>A soft brand-coloured picture, different per key, for a picture that has no bytes locally.</summary>
    private static string Placeholder(string key)
    {
        string[] palette = ["#1d1b4c", "#3d3a8c", "#f2c94c", "#e86a92", "#4caf7d", "#6c63ff"];
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(key));
        var a = palette[hash[0] % palette.Length];
        var b = palette[(hash[1] % (palette.Length - 1) + 1 + hash[0] % palette.Length) % palette.Length];
        var x = 80 + hash[2] % 240;
        var y = 60 + hash[3] % 120;
        return $"""
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240" preserveAspectRatio="xMidYMid slice">
            <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{a}"/><stop offset="1" stop-color="{b}"/></linearGradient></defs>
            <rect width="400" height="240" fill="url(#g)"/>
            <circle cx="{x}" cy="{y}" r="70" fill="#ffffff" fill-opacity="0.18"/>
            <circle cx="{400 - x}" cy="{240 - y}" r="40" fill="#ffffff" fill-opacity="0.12"/>
            </svg>
            """;
    }
}
